import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { createHash, timingSafeEqual } from "node:crypto";
import { cabinets } from "./catalog.js";
import { deviceDefinition } from "./registry.js";
import { cabinetModel, diagnose, MAIN_ID } from "./diagnosis.js";
import { componentPatchSchema, repairSchema } from "./components.js";
import {
  telemetrySchema,
  localDay,
  rangeFor,
  aggregateEnergy,
  totalKwh,
  relayStateSchema,
  relayCommandSchema,
} from "./domain.js";

const LAN_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;

export function createApp({
  store,
  verifyToken,
  allowedEmails = [],
  accessMode = "allowlist",
  deviceKeys = {},
  frontendOrigin = "http://localhost:3000",
  allowLanOrigins = false,
}) {
  const app = express();
  const allowedOrigins = (typeof frontendOrigin === "string"
    ? frontendOrigin
    : "http://localhost:3000"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      // allowLanOrigins: mở web từ máy khác trong cùng mạng LAN (điện thoại, laptop bạn) theo IP nội bộ.
      origin: (origin, cb) => {
        const list = allowedOrigins.length ? allowedOrigins : ["http://localhost:3000"];
        if (!origin || list.includes(origin)) return cb(null, true);
        cb(null, allowLanOrigins && LAN_ORIGIN.test(origin));
      },
      methods: ["GET", "POST", "PATCH"],
    }),
  );
  app.use(express.json({ limit: "16kb" }));
  app.use(
    rateLimit({
      windowMs: 60000,
      limit: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );
  app.get("/health", (_, res) =>
    res.json({ status: "ok", service: "powergrid-api" }),
  );
  function validDeviceKey(id, submitted) {
    if (typeof id !== "string" || typeof submitted !== "string") return false;
    const key = Object.hasOwn(deviceKeys, id) ? deviceKeys[id] : null;
    if (typeof key !== "string") return false;
    const hash = (s) => createHash("sha256").update(s).digest();
    const keyHash = hash(key);
    const submittedHash = hash(submitted);
    if (keyHash.length !== submittedHash.length) return false;
    return timingSafeEqual(keyHash, submittedHash);
  }
  // A provisioned device announces its identity before sending measurements.
  app.post("/api/devices/register", async (req, res) => {
    const parsed = deviceDefinition.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({
          error: "Khai báo thiết bị không hợp lệ",
          details: parsed.error.issues,
        });
    if (!validDeviceKey(parsed.data.id, req.get("x-device-key")))
      return res.status(401).json({ error: "Khóa thiết bị không hợp lệ" });
    const result = await store.registerDevice(parsed.data);
    if (result === "conflict")
      return res
        .status(409)
        .json({
          error:
            "ID đã đăng ký với cấu hình khác. Kiểm tra khai báo hoặc cập nhật cấu hình trong Firestore.",
        });
    res
      .status(result === "created" ? 201 : 200)
      .json({ ok: true, status: result });
  });
  app.post("/api/telemetry", async (req, res) => {
    const result = telemetrySchema.safeParse(req.body);
    if (!result.success)
      return res.status(400).json({
        error: "Dữ liệu đo không hợp lệ",
        details: result.error.issues,
      });
    const sample = result.data;
    if (!validDeviceKey(sample.deviceId, req.get("x-device-key")))
      return res.status(401).json({ error: "Khóa thiết bị không hợp lệ" });
    const device = await store.getDevice(sample.deviceId);
    if (!device)
      return res
        .status(409)
        .json({
          error: "DEVICE_NOT_REGISTERED",
          message: "Gọi /api/devices/register trước khi gửi số liệu.",
        });
    const clockSkewMs = Math.abs(Date.now() - Date.parse(sample.timestamp));
    const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
    if (Number.isNaN(clockSkewMs) || clockSkewMs > MAX_CLOCK_SKEW_MS)
      return res
        .status(400)
        .json({
          error:
            "Đồng hồ thiết bị lệch quá 24 giờ. Hãy đồng bộ NTP hoặc đặt thời gian đúng.",
        });
    try {
      res.status(202).json(await store.ingest(sample, device));
    } catch (error) {
      if (["OUT_OF_ORDER", "ENERGY_JUMP"].includes(error.message))
        return res.status(409).json({ error: error.message });
      throw error;
    }
  });
  app.post("/api/devices/:id/relays", async (req, res) => {
    const id = req.params.id;
    if (!/^[a-z0-9-]{1,50}$/.test(id))
      return res.status(400).json({ error: "Mã thiết bị không hợp lệ" });
    const parsed = relayStateSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({ error: "Trạng thái relay không hợp lệ" });
    if (!validDeviceKey(id, req.get("x-device-key")))
      return res.status(401).json({ error: "Khóa thiết bị không hợp lệ" });
    if (!(await store.getDevice(id)))
      return res.status(409).json({ error: "DEVICE_NOT_REGISTERED" });
    await store.updateRelayState(id, parsed.data.relays);
    res.status(202).json({ accepted: true });
  });
  app.get("/api/devices/:id/relay-commands", async (req, res) => {
    const id = req.params.id;
    if (!validDeviceKey(id, req.get("x-device-key")))
      return res.status(401).json({ error: "Khóa thiết bị không hợp lệ" });
    res.json({ commands: await store.listRelayCommands(id) });
  });
  app.use("/api", async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return res.status(401).json({ error: "Vui lòng đăng nhập" });
    try {
      req.user = await verifyToken(token);
    } catch (error) {
      console.error("Firebase token verification failed:", error.code || error.message);
      return res
        .status(401)
        .json({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" });
    }
    if (
      !req.user.email ||
      (accessMode !== "registered" &&
        !allowedEmails.includes(req.user.email.toLowerCase()))
    )
      return res
        .status(403)
        .json({ error: "Tài khoản chưa được cấp quyền giám sát hệ thống" });
    next();
  });
  app.get("/api/bootstrap", async (req, res) => {
    const devices = await store.listDevices();
    const today = localDay();
    const data = await store.snapshot(today);
    const cabinetOf = (id) => devices.find((d) => d.id === id)?.cabinetId;
    const states = data.states || {};
    const fresh = (r) => r && Date.now() - Date.parse(r.timestamp) < 60000;
    const readingOf = (id) => data.readings.find((r) => r.deviceId === id);
    // Tủ tổng: phần công suất không thuộc 2 tủ tầng đo được (QF3 tủ điều khiển + tổn hao + rò).
    const mainDevice = devices.find((d) => d.cabinetId === MAIN_ID);
    const floors = devices.filter((d) => d.cabinetId !== MAIN_ID);
    const balance =
      mainDevice && fresh(readingOf(mainDevice.id)) && floors.length && floors.every((d) => fresh(readingOf(d.id)))
        ? (() => {
            const main = readingOf(mainDevice.id).powerW;
            const sumFloors = floors.reduce((s, d) => s + readingOf(d.id).powerW, 0);
            return { main, floors: sumFloors, other: main - sumFloors };
          })()
        : null;
    const diagnoses = Object.fromEntries(
      devices.map((d) => [
        d.id,
        diagnose(
          cabinetModel(d.cabinetId),
          states[d.id],
          readingOf(d.id),
          data.incidents.filter((i) => i.deviceId === d.id && i.status === "open" && i.active),
          d.cabinetId === MAIN_ID ? balance : null,
        ),
      ]),
    );
    res.json({
      cabinets,
      components: data.components || [],
      repairs: data.repairs || [],
      diagnoses,
      selfTests: Object.fromEntries(devices.map((d) => [d.id, states[d.id]?.test || null])),
      verifying: Object.fromEntries(devices.map((d) => [d.id, states[d.id]?.verify || null])),
      devices: devices.map((d) => {
        const latest = data.readings.find((r) => r.deviceId === d.id);
        const relayState = data.relayStates?.find((r) => r.deviceId === d.id);
        return {
          ...d,
          latest: latest
            ? { ...latest, relays: relayState?.relays || latest.relays }
            : relayState
              ? {
                  deviceId: d.id,
                  timestamp: relayState.updatedAt,
                  relays: relayState.relays,
                }
              : null,
          online: !!latest && Date.now() - Date.parse(latest.timestamp) < 60000,
        };
      }),
      incidents: data.incidents,
      incidentHistoryLimit: 200,
      todayKwh: totalKwh(
        data.days.filter((r) => r.date === today),
        cabinetOf,
      ),
      monthKwh: totalKwh(data.days, cabinetOf),
      dailyByDevice: Object.fromEntries(
        devices.map((d) => {
          const rows = data.days.filter(
            (r) => r.date === today && r.deviceId === d.id,
          );
          return [
            d.id,
            rows.length ? rows.reduce((s, r) => s + r.kwh, 0) : null,
          ];
        }),
      ),
      serverTime: new Date().toISOString(),
    });
  });
  app.patch("/api/devices/:id/relays/:channel", async (req, res) => {
    const parsed = relayCommandSchema.safeParse({
      channel: Number(req.params.channel),
      state: req.body?.state,
    });
    if (!parsed.success)
      return res.status(400).json({ error: "Lệnh relay không hợp lệ" });
    if (!(await store.getDevice(req.params.id)))
      return res.status(404).json({ error: "Thiết bị không tồn tại" });
    if (await store.selfTestRunning?.(req.params.id))
      return res.status(409).json({ error: "Tủ đang tự kiểm tra. Chờ xong hoặc dừng tự kiểm tra trước khi bật/tắt tay." });
    await store.setRelayCommand(
      req.params.id,
      parsed.data.channel,
      parsed.data.state,
    );
    res.status(202).json({ accepted: true });
  });
  app.get("/api/energy", async (req, res) => {
    const devices = await store.listDevices();
    const period = req.query.period || "week",
      anchor = req.query.anchor || localDay();
    let range;
    try {
      range = rangeFor(period, anchor);
    } catch {
      return res
        .status(400)
        .json({ error: "Khoảng thời gian/ngày không hợp lệ" });
    }
    const deviceId = req.query.deviceId;
    if (deviceId && !devices.some((d) => d.id === deviceId))
      return res.status(400).json({ error: "Thiết bị không tồn tại" });
    const rows = await store.energy(range.start, range.end);
    res.json({
      period,
      anchor,
      rows: aggregateEnergy(
        deviceId ? rows.filter((r) => r.deviceId === deviceId) : rows,
        range,
        period,
        devices,
      ),
      note: "Chỉ tính khoảng đo hợp lệ; khoảng mất dữ liệu trên 15 phút bị bỏ qua. Khoảng qua nửa đêm được phân bổ theo thời gian.",
    });
  });
  app.patch("/api/incidents/:id/resolve", async (req, res) => {
    if (!/^[a-zA-Z0-9_-]{1,150}$/.test(req.params.id))
      return res.status(400).json({ error: "Mã sự cố không hợp lệ" });
    const note = req.body?.note;
    if (
      typeof note !== "string" ||
      note.trim().length < 5 ||
      note.length > 1000
    )
      return res
        .status(400)
        .json({ error: "Nhập ghi chú xử lý từ 5 đến 1000 ký tự" });
    const status = await store.resolve(
      req.params.id,
      note.trim(),
      req.user.email,
    );
    if (status === "missing")
      return res.status(404).json({ error: "Không tìm thấy sự cố" });
    if (status === "active")
      return res.status(409).json({
        error:
          "Thiết bị vẫn đang báo lỗi. Chờ thông số trở về bình thường trước khi hoàn tất xử lý.",
      });
    res.json({ ok: true });
  });
  // ----- Khoanh vùng & sửa chữa
  const idOk = (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,150}$/.test(s);
  app.post("/api/devices/:id/self-test", async (req, res) => {
    const device = idOk(req.params.id) ? await store.getDevice(req.params.id) : null;
    if (!device) return res.status(404).json({ error: "Thiết bị không tồn tại" });
    const mode = req.body?.mode === "learn" ? "learn" : "check";
    const result = await store.startSelfTest(device, req.user.email, mode);
    if (result.status === "busy") return res.status(409).json({ error: "Tủ đang tự kiểm tra." });
    if (result.status === "offline")
      return res.status(409).json({ error: "Tủ đang mất kết nối, không gửi được lệnh tự kiểm tra." });
    if (result.status === "unsupported")
      return res.status(400).json({ error: "Tủ này không có ngõ ra điều khiển để tự kiểm tra." });
    res.status(202).json({ ok: true, test: result.test });
  });
  app.post("/api/devices/:id/self-test/cancel", async (req, res) => {
    const device = idOk(req.params.id) ? await store.getDevice(req.params.id) : null;
    if (!device) return res.status(404).json({ error: "Thiết bị không tồn tại" });
    res.json({ ok: true, status: (await store.cancelSelfTest(device, req.user.email)).status });
  });
  app.post("/api/repairs", async (req, res) => {
    const parsed = repairSchema.safeParse(req.body);
    if (!parsed.success)
      return res.status(400).json({
        error: parsed.error.issues[0]?.path?.includes("note")
          ? "Nhập nội dung sửa chữa từ 5 đến 1000 ký tự"
          : parsed.error.issues[0]?.message || "Phiếu sửa chữa không hợp lệ",
      });
    const result = await store.createRepair(parsed.data, req.user.email);
    if (result.status === "no_device")
      return res.status(409).json({ error: "Tủ chưa có thiết bị đo đăng ký nên không xác nhận được." });
    res.status(201).json({ ok: true, repair: result.repair });
  });
  app.post("/api/repairs/:id/cancel", async (req, res) => {
    if (!idOk(req.params.id)) return res.status(400).json({ error: "Mã phiếu không hợp lệ" });
    const status = await store.cancelRepair(req.params.id, req.user.email);
    if (status === "missing") return res.status(404).json({ error: "Không tìm thấy phiếu sửa chữa" });
    if (status === "closed") return res.status(409).json({ error: "Phiếu đã hoàn tất hoặc đã huỷ." });
    res.json({ ok: true });
  });
  app.patch("/api/components/:id", async (req, res) => {
    const parsed = componentPatchSchema.safeParse(req.body);
    if (!idOk(req.params.id) || !parsed.success)
      return res.status(400).json({ error: "Thông tin thiết bị không hợp lệ" });
    const status = await store.updateComponent(req.params.id, parsed.data, req.user.email);
    if (status === "missing") return res.status(404).json({ error: "Thiết bị không tồn tại" });
    res.json({ ok: true });
  });
  app.use((req, res) => res.status(404).json({ error: "Không tìm thấy API" }));
  app.use((error, req, res, next) => {
    console.error(error.message);
    res.status(error.status === 400 ? 400 : 500).json({
      error:
        error.status === 400
          ? "JSON không hợp lệ"
          : "Không thể xử lý yêu cầu. Vui lòng thử lại.",
    });
  });
  return app;
}
