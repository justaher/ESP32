// Thiết bị bên trong từng tủ (CB, relay, contactor, đèn, quạt, bơm, sò TEC, nguồn, node...).
// Danh mục cố định lấy từ bản vẽ (frontend/lib/diagnosis.ts); Firestore `components/{cabinetId}__{tag}` chỉ lưu
// phần thay đổi theo thời gian: model, số seri, ngày lắp, số lần sửa, số lần thay, trạng thái.
import { z } from "zod";
import { allModels, MAIN_ID } from "./diagnosis.js";

export const componentId = (cabinetId, tag) => `${cabinetId}__${tag}`;

export function defaultComponents() {
  return allModels().flatMap((m) =>
    m.parts.map((p) => ({
      id: componentId(m.cabinetId, p.tag),
      cabinetId: m.cabinetId,
      tag: p.tag,
      name: p.name,
      kind: p.kind,
      ratedW: p.ratedW ?? null,
      unit: p.unit ?? null,
      test: p.test,
      model: null,
      serial: null,
      installedAt: null,
      repairCount: 0,
      replaceCount: 0,
      lastRepairAt: null,
      lastAction: null,
      status: "ok",
    })),
  );
}
const MUTABLE = [
  "model",
  "serial",
  "installedAt",
  "repairCount",
  "replaceCount",
  "lastRepairAt",
  "lastAction",
  "status",
  "updatedAt",
  "updatedBy",
];
export function mergeComponents(records) {
  const byId = new Map(records.map((r) => [r.id, r]));
  return defaultComponents().map((c) => {
    const r = byId.get(c.id);
    if (!r) return c;
    const out = { ...c };
    for (const k of MUTABLE) if (r[k] !== undefined) out[k] = r[k];
    return out;
  });
}
export const findComponent = (cabinetId, tag) =>
  defaultComponents().find((c) => c.cabinetId === cabinetId && c.tag === tag) ?? null;

const text = (max) => z.string().trim().max(max);
export const componentPatchSchema = z
  .object({
    model: text(80).nullable().optional(),
    serial: text(80).nullable().optional(),
    installedAt: z.iso.date().nullable().optional(),
  })
  .strict();
export const repairSchema = z
  .object({
    cabinetId: z.enum(["cabinet-main", "cabinet-1", "cabinet-2"]),
    actions: z
      .array(
        z
          .object({
            tag: z.string().regex(/^[A-Za-z0-9]{1,12}$/),
            action: z.enum(["repair", "replace"]),
            model: text(80).optional(),
            serial: text(80).optional(),
            note: text(300).optional(),
          })
          .strict(),
      )
      .max(20),
    note: z.string().trim().min(5).max(1000),
    selfTest: z.boolean().optional(),
  })
  .strict()
  .refine((r) => r.actions.every((a) => findComponent(r.cabinetId, a.tag)), "Thiết bị không thuộc tủ đã chọn")
  .refine((r) => new Set(r.actions.map((a) => a.tag)).size === r.actions.length, "Mỗi thiết bị chỉ ghi một lần");

/** Sửa ở tủ tổng ảnh hưởng mọi tủ (Q0 cắt cả tòa nhà); sửa ở tủ tầng chỉ ảnh hưởng tủ đó. */
export const affectedDeviceIds = (cabinetId, devices) =>
  devices
    .filter((d) => cabinetId === MAIN_ID || d.cabinetId === cabinetId)
    .map((d) => d.id);

/** Thông số lưu kèm sự cố / phiếu sửa: trước sự cố và khi chạy lại bình thường. */
export const pickReading = (r) =>
  r
    ? {
        timestamp: r.timestamp,
        voltage: r.voltage,
        current: r.current,
        powerW: r.powerW,
        ...(r.powerFactor !== undefined ? { powerFactor: r.powerFactor } : {}),
        ...(r.frequency !== undefined ? { frequency: r.frequency } : {}),
        ...(Array.isArray(r.relays) ? { relays: r.relays } : {}),
      }
    : null;
