"use client";
// Khoanh vùng thiết bị hỏng trong tủ (1 PZEM đo tổng), tự kiểm tra từng kênh, thiết bị trong tủ và phiếu sửa chữa.
// Dữ liệu tính ở backend (lib/diagnosis.ts dùng chung) và trả về trong /api/bootstrap.
import { useState } from "react";
import type { FormEvent } from "react";
import {
  Check,
  CircleCheck,
  ClipboardCheck,
  FlaskConical,
  LoaderCircle,
  Pencil,
  RotateCcw,
  ScanSearch,
  Square,
  Wrench,
} from "lucide-react";
import type { Component, DataSource, Device, ReadingSnap, Repair, Snapshot } from "../lib/types";
import type { Level } from "../lib/model";
import { cabinetMeta, dateTime, fmt } from "../lib/model";
import { cabinetModel, selfTestProgress, verdictText, VERIFY_SAMPLES } from "../lib/diagnosis";
import type { Suspect, Verdict } from "../lib/diagnosis";
import { Modal, StatusPill } from "./ui";

export type Notify = (level: Level, text: string) => void;
type Common = { device: Device; data: Snapshot; source: DataSource; live: boolean; notify: Notify; onChanged: () => void };

const VERDICT_LEVEL: Record<Verdict | "unknown", Level> = {
  ok: "ok",
  dead: "crit",
  weak: "warn",
  over: "warn",
  no_feedback: "warn",
  timeout: "off",
  unknown: "off",
};
const pct = (x: number) => `${Math.round(x * 100)} %`;
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/* ================================================================ Khoanh vùng + tự kiểm tra */
export function DiagnosisCard({ device, data, source, live, notify, onChanged }: Common) {
  const d = data.diagnoses?.[device.id];
  const test = data.selfTests?.[device.id] ?? null;
  const model = cabinetModel(device.cabinetId);
  const [ask, setAsk] = useState<"check" | "learn" | null>(null);
  const [busy, setBusy] = useState(false);
  if (!d) return null;
  const running = test?.status === "running";
  const prog = test && running ? selfTestProgress(model, test) : null;
  const top = d.suspects;
  const tie = top.length > 1 && Math.abs(top[0].score - top[1].score) < 0.05;

  async function start(mode: "check" | "learn") {
    setBusy(true);
    try {
      await source.startSelfTest(device.id, mode);
      notify("info", "Đã gửi lệnh tự kiểm tra. Các kênh sẽ được tắt rồi bật lần lượt.");
      setAsk(null);
      onChanged();
    } catch (e) {
      notify("crit", errText(e, "Không bắt đầu được tự kiểm tra"));
    } finally {
      setBusy(false);
    }
  }
  async function stop() {
    setBusy(true);
    try {
      await source.cancelSelfTest(device.id);
      notify("info", "Đã dừng tự kiểm tra, trả các kênh về trạng thái ban đầu.");
      onChanged();
    } catch (e) {
      notify("crit", errText(e, "Không dừng được"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card diag">
      <header className="card-head wrap">
        <div>
          <h2>
            <ScanSearch size={17} /> Khoanh vùng thiết bị hỏng
          </h2>
          <p className="caption">
            Một PZEM đo tổng tủ · so bậc nhảy công suất P/Q khi từng kênh đóng cắt với chữ ký của từng tải
          </p>
        </div>
        {d.canSelfTest && !running && (
          <div className="diag-actions">
            <button type="button" className="btn small" disabled={!live || busy} onClick={() => setAsk("check")} title={live ? "" : "Tủ đang mất kết nối"}>
              <FlaskConical size={14} /> Tự kiểm tra từng thiết bị
            </button>
          </div>
        )}
      </header>

      {running && prog && (
        <div className="selftest-run" role="status">
          <div className="selftest-top">
            <b>
              <LoaderCircle size={14} className="spin" /> Đang tự kiểm tra · bước {prog.done + 1}/{prog.total}
            </b>
            <button type="button" className="btn small ghost" disabled={busy} onClick={stop}>
              <Square size={13} /> Dừng
            </button>
          </div>
          <div className="bar" aria-hidden>
            <i style={{ width: `${(prog.done / prog.total) * 100}%` }} />
          </div>
          <small className="muted">
            {prog.text} · còn khoảng {Math.max(10, prog.etaS)} s · lệnh bật/tắt tay bị khoá trong lúc kiểm tra
          </small>
        </div>
      )}

      {top.length ? (
        <>
          <ol className="suspects">
            {top.map((s, k) => (
              <SuspectRow key={s.cabinetId + s.tag} s={s} rank={k + 1} own={s.cabinetId === device.cabinetId} />
            ))}
          </ol>
          {tie && (
            <p className="notice lv-info">
              {top[0].tag} và {top[1].tag} có cùng chữ ký điện nên phép đo tổng không tách được.{" "}
              {d.canSelfTest
                ? "Bấm Tự kiểm tra: web bật riêng từng kênh để chỉ đích danh thiết bị hỏng."
                : "Kiểm tra trực tiếp theo hướng dẫn của từng thiết bị (ví dụ sò nào không lạnh, rơ-le nhiệt nào hở)."}
            </p>
          )}
        </>
      ) : (
        <div className="empty diag-ok">
          <CircleCheck size={18} />
          <span>
            Không có thiết bị nào bị nghi.
            {d.expectedW != null && d.measuredW != null && live
              ? ` Tổng công suất ${fmt(d.measuredW, 1)} W khớp chữ ký ${fmt(d.expectedW, 1)} W.`
              : ""}
          </span>
        </div>
      )}

      {d.balance && (
        <p className="caption balance">
          Tủ tổng {fmt(d.balance.main, 0)} W = hai tủ tầng {fmt(d.balance.floors, 0)} W + phần còn lại{" "}
          <b>{fmt(d.balance.other, 0)} W</b> (QF3 tủ phòng điều khiển, node, tổn hao dây). Phần còn lại tăng bất thường → kiểm tra
          nhánh QF3 hoặc rò điện.
        </p>
      )}

      {d.units.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Kênh / khối tải</th>
                <th>Trạng thái</th>
                <th className="num">Chữ ký</th>
                <th>Bậc nhảy gần nhất</th>
                <th>Kết luận</th>
              </tr>
            </thead>
            <tbody>
              {d.units.map((u) => (
                <tr key={u.tag}>
                  <td>
                    <b>{u.tag}</b> <span className="muted">{u.label}</span>
                  </td>
                  <td>{u.on ? "Đang đóng" : "Đang cắt"}</td>
                  <td className="num">
                    {fmt(u.expected, 1)} W
                    <small className="muted"> {u.learned ? `· học ${u.samples} lần` : "· định mức"}</small>
                  </td>
                  <td className="mono">
                    {u.last ? (
                      <>
                        {fmt(u.last.c, 1)} / {fmt(u.last.e, 1)} W <small className="muted">{dateTime(u.last.at)}</small>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <StatusPill level={VERDICT_LEVEL[u.status]}>
                      {u.status === "unknown" ? "Chưa đo" : verdictText(u.status)}
                    </StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {test && !running && (
        <div className={`selftest-done lv-${test.status === "done" ? (test.results.some((r) => r.verdict !== "ok") ? "warn" : "ok") : "crit"}`}>
          <b>
            Tự kiểm tra {test.status === "done" ? "hoàn tất" : test.status === "cancelled" ? "đã dừng" : "không hoàn tất"} ·{" "}
            {dateTime(test.finishedAt ?? test.startedAt)}
          </b>
          {test.error && <span> · {test.error}</span>}
          {test.results.length > 0 && (
            <ul>
              {test.results.map((r) => (
                <li key={r.unit + r.at}>
                  <StatusPill level={VERDICT_LEVEL[r.verdict]}>{r.unit}</StatusPill> {r.label}: đo {fmt(r.c, 1)} W, kỳ vọng {fmt(r.e, 1)} W –{" "}
                  {verdictText(r.verdict)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {d.canSelfTest && !running && (
        <p className="caption">
          Mới lắp đặt hoặc vừa thay nhiều tải?{" "}
          <button type="button" className="text-btn" disabled={!live || busy} onClick={() => setAsk("learn")}>
            <RotateCcw size={12} /> Học lại chữ ký toàn bộ tủ
          </button>
        </p>
      )}

      {ask && (
        <Modal
          title={ask === "learn" ? "Học lại chữ ký tải?" : "Tự kiểm tra từng thiết bị?"}
          eyebrow={cabinetMeta(device.cabinetId).short}
          onClose={() => setAsk(null)}
          busy={busy}
        >
          <p className="modal-text">
            Web sẽ <b>tắt tất cả {model.units.length} kênh</b>, đo công suất nền, rồi <b>bật riêng từng kênh</b> (
            {model.units.map((u) => u.label).join(", ")}) để đo bậc nhảy P/Q. Mất khoảng {model.units.length * 20 + 10} s; xong sẽ trả
            các kênh về trạng thái hiện tại.
          </p>
          {cabinetModel(device.cabinetId).units.some((u) => u.cmdBit != null) && (
            <p className="notice lv-warn">Công tắc SA tại tủ phải ở AUTO. Cụm làm lạnh và quạt hút sẽ dừng/chạy lại trong lúc kiểm tra.</p>
          )}
          {ask === "learn" && (
            <p className="notice lv-info">Chỉ dùng khi chắc chắn mọi tải đang tốt: số đo lần này được lấy làm chữ ký chuẩn.</p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsk(null)}>
              Hủy
            </button>
            <button type="button" className="btn primary" data-autofocus disabled={busy} onClick={() => start(ask)}>
              {busy ? <LoaderCircle className="spin" size={15} /> : <FlaskConical size={15} />} Bắt đầu
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function SuspectRow({ s, rank, own }: { s: Suspect; rank: number; own: boolean }) {
  return (
    <li className="suspect">
      <span className="suspect-rank">{rank}</span>
      <div className="suspect-body">
        <div className="suspect-top">
          <b>
            {s.tag} · {s.name}
          </b>
          {!own && <span className="chip">{cabinetMeta(s.cabinetId).short}</span>}
          <span className="suspect-score mono">{pct(s.score)}</span>
        </div>
        <div className="bar" aria-hidden>
          <i style={{ width: pct(s.score) }} />
        </div>
        <p>{s.reason}</p>
        {s.test && (
          <details>
            <summary>Cách kiểm tra</summary>
            <p>{s.test}</p>
          </details>
        )}
      </div>
    </li>
  );
}

/* ================================================================ Thiết bị trong tủ */
export function ComponentsCard({ device, data, source, notify, onChanged }: Common) {
  const list = (data.components ?? []).filter((c) => c.cabinetId === device.cabinetId);
  const suspects = data.diagnoses?.[device.id]?.suspects ?? [];
  const [edit, setEdit] = useState<Component | null>(null);
  if (!list.length) return null;
  const score = (tag: string) => suspects.find((s) => s.cabinetId === device.cabinetId && s.tag === tag)?.score ?? 0;
  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>Thiết bị trong tủ</h2>
          <p className="caption">Theo bản vẽ tủ · số lần sửa/thay tự tăng khi ghi phiếu sửa chữa</p>
        </div>
      </header>
      <div className="table-wrap">
        <table className="comp-table">
          <thead>
            <tr>
              <th>Ký hiệu</th>
              <th>Thiết bị</th>
              <th>Model · số seri</th>
              <th>Lắp đặt</th>
              <th className="num" title="Tổng số lần sửa chữa, kể cả các lần thay mới">Lần sửa</th>
              <th className="num" title="Số lần thay thiết bị mới">Lần thay</th>
              <th>Lần gần nhất</th>
              <th>Trạng thái</th>
              <th aria-label="Sửa thông tin" />
            </tr>
          </thead>
          <tbody>
            {list.map((c) => {
              const sc = score(c.tag);
              return (
                <tr key={c.id} className={sc >= 0.3 ? "row-suspect" : ""}>
                  <td>
                    <b>{c.tag}</b>
                  </td>
                  <td className="wrap-cell">
                    {c.name}
                    {c.ratedW ? <small className="muted"> · {c.ratedW} W</small> : null}
                  </td>
                  <td className="wrap-cell">
                    {c.model || c.serial ? (
                      <>
                        {c.model ?? "—"}
                        {c.serial ? <small className="muted mono"> · {c.serial}</small> : null}
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="mono">{c.installedAt ?? "—"}</td>
                  <td className="num">{c.repairCount}</td>
                  <td className="num">{c.replaceCount}</td>
                  <td className="wrap-cell">
                    {c.lastAction ? (
                      <>
                        {c.lastAction.action === "replace" ? "Thay mới" : "Sửa"} · {dateTime(c.lastAction.at)}
                        {c.lastAction.note ? <small className="muted"> · {c.lastAction.note}</small> : null}
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {c.status === "verifying" ? (
                      <StatusPill level="info">Chờ xác nhận</StatusPill>
                    ) : sc >= 0.3 ? (
                      <StatusPill level="warn">Nghi hỏng {pct(sc)}</StatusPill>
                    ) : (
                      <StatusPill level="ok">Bình thường</StatusPill>
                    )}
                  </td>
                  <td>
                    <button type="button" className="icon-btn" aria-label={`Sửa thông tin ${c.tag}`} onClick={() => setEdit(c)}>
                      <Pencil size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && <ComponentModal c={edit} source={source} notify={notify} onChanged={onChanged} onClose={() => setEdit(null)} />}
    </section>
  );
}

function ComponentModal({ c, source, notify, onChanged, onClose }: { c: Component; source: DataSource; notify: Notify; onChanged: () => void; onClose: () => void }) {
  const [model, setModel] = useState(c.model ?? "");
  const [serial, setSerial] = useState(c.serial ?? "");
  const [installedAt, setInstalledAt] = useState(c.installedAt ?? "");
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await source.updateComponent(c.id, { model: model.trim() || null, serial: serial.trim() || null, installedAt: installedAt || null });
      notify("ok", `Đã lưu thông tin ${c.tag}.`);
      onChanged();
      onClose();
    } catch (err) {
      notify("crit", errText(err, "Không lưu được"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={`${c.tag} · ${c.name}`} eyebrow="Thông tin thiết bị" onClose={onClose} busy={busy}>
      <form className="form" onSubmit={save}>
        <label htmlFor="cm-model">Model</label>
        <input id="cm-model" maxLength={80} value={model} onChange={(e) => setModel(e.target.value)} />
        <label htmlFor="cm-serial">Số seri</label>
        <input id="cm-serial" maxLength={80} value={serial} onChange={(e) => setSerial(e.target.value)} />
        <label htmlFor="cm-date">Ngày lắp đặt</label>
        <input id="cm-date" type="date" value={installedAt} onChange={(e) => setInstalledAt(e.target.value)} />
        <small className="muted">Số lần sửa/thay chỉ thay đổi qua phiếu sửa chữa.</small>
        <div className="modal-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
            Hủy
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Lưu
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ================================================================ Sửa chữa */
const REPAIR_STATUS: Record<Repair["status"], { level: Level; text: string }> = {
  verifying: { level: "info", text: "Đang xác nhận" },
  done: { level: "ok", text: "Đã xác nhận" },
  cancelled: { level: "off", text: "Đã huỷ" },
  superseded: { level: "off", text: "Thay bằng phiếu sau" },
};

export function RepairCard({ device, data, source, live, notify, onChanged }: Common) {
  const cabinetId = device.cabinetId;
  const repairs = (data.repairs ?? []).filter((r) => r.cabinetId === cabinetId || r.devices.includes(device.id));
  const active = repairs.find((r) => r.status === "verifying");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data.components) return null;
  async function cancel(r: Repair) {
    setBusy(true);
    try {
      await source.cancelRepair(r.id);
      notify("info", "Đã huỷ phiếu sửa chữa.");
      onChanged();
    } catch (e) {
      notify("crit", errText(e, "Không huỷ được"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card">
      <header className="card-head wrap">
        <div>
          <h2>
            <Wrench size={16} /> Sửa chữa & xác nhận
          </h2>
          <p className="caption">
            Ghi thiết bị đã sửa/thay → web tự chờ tủ chạy lại bình thường {VERIFY_SAMPLES} mẫu liên tiếp, rồi tự đóng mọi sự cố liên quan
            và lưu thông số trước/sau
          </p>
        </div>
        <button type="button" className="btn small primary" onClick={() => setOpen(true)}>
          <ClipboardCheck size={14} /> Ghi nhận sửa chữa
        </button>
      </header>

      {active && (
        <div className="repair-active notice lv-info" role="status">
          <div className="selftest-top">
            <b>
              <LoaderCircle size={14} className="spin" /> Phiếu {active.id} đang chờ xác nhận
            </b>
            <button type="button" className="btn small ghost" disabled={busy} onClick={() => cancel(active)}>
              Huỷ phiếu
            </button>
          </div>
          <ul className="verify-list">
            {active.devices.map((id) => {
              const dev = data.devices.find((x) => x.id === id);
              const v = active.verified[id];
              const streak = data.verifying?.[id]?.repairId === active.id ? data.verifying[id]!.streak : 0;
              return (
                <li key={id}>
                  {v ? <CircleCheck size={14} className="ok-ico" /> : <LoaderCircle size={14} className="spin" />}{" "}
                  {cabinetMeta(dev?.cabinetId ?? "").short}:{" "}
                  {v
                    ? `chạy lại bình thường lúc ${dateTime(v.at)}`
                    : !dev?.online
                      ? "đang chờ tủ kết nối lại"
                      : `${streak}/${VERIFY_SAMPLES} mẫu bình thường liên tiếp`}
                </li>
              );
            })}
          </ul>
          <small className="muted">
            Còn sự cố đang xảy ra thì phiếu chưa đạt. Thiết bị vừa thay đang tắt? Bật nó hoặc chạy Tự kiểm tra để web đo được.
          </small>
        </div>
      )}

      {repairs.length ? (
        <ol className="repairs">
          {repairs.slice(0, 5).map((r) => (
            <RepairItem key={r.id} r={r} data={data} />
          ))}
        </ol>
      ) : (
        <div className="empty">
          <Wrench size={18} /> Chưa có phiếu sửa chữa nào cho tủ này.
        </div>
      )}
      {open && (
        <RepairModal
          device={device}
          data={data}
          source={source}
          live={live}
          notify={notify}
          onChanged={onChanged}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

function SnapRow({ label, s }: { label: string; s: ReadingSnap | null | undefined }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{s ? fmt(s.voltage, 1) : "—"}</td>
      <td className="num">{s ? fmt(s.current, 3) : "—"}</td>
      <td className="num">{s ? fmt(s.powerW, 1) : "—"}</td>
      <td className="num">{s?.powerFactor != null ? fmt(s.powerFactor, 2) : "—"}</td>
    </tr>
  );
}
export function ReadingCompare({ rows }: { rows: { label: string; s: ReadingSnap | null | undefined }[] }) {
  return (
    <div className="table-wrap compact-table">
      <table>
        <thead>
          <tr>
            <th>Thông số</th>
            <th className="num">U (V)</th>
            <th className="num">I (A)</th>
            <th className="num">P (W)</th>
            <th className="num">cos φ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <SnapRow key={r.label} label={r.label} s={r.s} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RepairItem({ r, data }: { r: Repair; data: Snapshot }) {
  const st = REPAIR_STATUS[r.status];
  return (
    <li className="repair">
      <div className="repair-head">
        <div>
          <b>{r.actions.length ? r.actions.map((a) => `${a.action === "replace" ? "Thay" : "Sửa"} ${a.tag}`).join(", ") : "Xử lý không thay thiết bị"}</b>
          <p className="muted">
            {dateTime(r.createdAt)} · {r.createdBy} · {cabinetMeta(r.cabinetId).short}
          </p>
        </div>
        <StatusPill level={st.level}>{st.text}</StatusPill>
      </div>
      <p className="incident-note">“{r.note}”</p>
      {r.actions.some((a) => a.model || a.serial || a.note) && (
        <ul className="repair-actions">
          {r.actions.map((a) => (
            <li key={a.tag}>
              <b>{a.tag}</b> {a.name}
              {a.action === "replace" && (a.model || a.serial) ? ` → mới: ${[a.model, a.serial].filter(Boolean).join(" · ")}` : ""}
              {a.note ? ` · ${a.note}` : ""}
            </li>
          ))}
        </ul>
      )}
      {r.status === "done" && (
        <>
          {r.devices.map((id) => (
            <div key={id} className="repair-compare">
              <span className="label">{cabinetMeta(data.devices.find((d) => d.id === id)?.cabinetId ?? "").short}</span>
              <ReadingCompare
                rows={[
                  { label: "Trước sửa", s: r.before?.[id] },
                  { label: "Sau sửa", s: r.after?.[id] },
                ]}
              />
            </div>
          ))}
          <p className="caption">
            Xác nhận lúc {r.doneAt ? dateTime(r.doneAt) : "—"} · tự đóng {r.closedIncidents?.length ?? 0} sự cố
          </p>
        </>
      )}
    </li>
  );
}

function RepairModal({ device, data, source, live, notify, onChanged, onClose }: Common & { onClose: () => void }) {
  const cabinetId = device.cabinetId;
  const diag = data.diagnoses?.[device.id];
  const suspects = (diag?.suspects ?? []).filter((s) => s.cabinetId === cabinetId);
  // Thiết bị bị nghi lên đầu danh sách (theo mức nghi), còn lại giữ thứ tự bản vẽ.
  const [parts] = useState(() => {
    const list = (data.components ?? []).filter((c) => c.cabinetId === cabinetId);
    const rank = (tag: string) => suspects.find((x) => x.tag === tag)?.score ?? 0;
    return list.map((c, k) => ({ c, k, r: rank(c.tag) })).sort((a, b) => b.r - a.r || a.k - b.k).map((x) => x.c);
  });
  const [sel, setSel] = useState<Record<string, { action: "repair" | "replace"; model: string; serial: string; note: string }>>(() =>
    suspects[0] && suspects[0].score >= 0.3 ? { [suspects[0].tag]: { action: "replace", model: "", serial: "", note: "" } } : {},
  );
  const [note, setNote] = useState("");
  const [selfTest, setSelfTest] = useState(Boolean(diag?.canSelfTest && live));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = data.incidents.filter((i) => i.status === "open" && (cabinetId === "cabinet-main" || i.cabinetId === cabinetId));
  const toggle = (tag: string) =>
    setSel((s) => {
      const next = { ...s };
      if (next[tag]) delete next[tag];
      else next[tag] = { action: "repair", model: "", serial: "", note: "" };
      return next;
    });
  const patch = (tag: string, p: Partial<(typeof sel)[string]>) => setSel((s) => ({ ...s, [tag]: { ...s[tag], ...p } }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await source.createRepair({
        cabinetId,
        note: note.trim(),
        selfTest: selfTest && Boolean(diag?.canSelfTest),
        actions: Object.entries(sel).map(([tag, a]) => ({
          tag,
          action: a.action,
          ...(a.action === "replace" && a.model.trim() ? { model: a.model.trim() } : {}),
          ...(a.action === "replace" && a.serial.trim() ? { serial: a.serial.trim() } : {}),
          ...(a.note.trim() ? { note: a.note.trim() } : {}),
        })),
      });
      notify("ok", `Đã lưu phiếu sửa chữa. Web đang chờ ${r.devices.length > 1 ? `${r.devices.length} tủ` : "tủ"} chạy lại bình thường để tự đóng sự cố.`);
      onChanged();
      onClose();
    } catch (err) {
      setError(errText(err, "Không lưu được phiếu sửa chữa"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Ghi nhận sửa chữa" eyebrow={cabinetMeta(cabinetId).short} onClose={onClose} busy={busy}>
      <form className="form repair-form" onSubmit={submit}>
        <p className="modal-text">
          {open.length
            ? `${open.length} sự cố đang mở của ${cabinetId === "cabinet-main" ? "toàn tòa nhà" : "tủ này"} sẽ được gắn vào phiếu và tự đóng khi mọi tủ liên quan chạy lại bình thường.`
            : "Tủ không có sự cố đang mở: phiếu vẫn được lưu để cộng số lần sửa/thay và cập nhật thiết bị."}
        </p>
        <span className="label">Thiết bị đã sửa hoặc thay</span>
        <div className="part-pick">
          {parts.map((c) => {
            const s = suspects.find((x) => x.tag === c.tag);
            const on = Boolean(sel[c.tag]);
            return (
              <div key={c.id} className={"part-row" + (on ? " on" : "")}>
                <label className="part-check">
                  <input type="checkbox" aria-label={`${c.tag} ${c.name}`} checked={on} onChange={() => toggle(c.tag)} />
                  <b>{c.tag}</b> <span>{c.name}</span>
                  {s && <span className="chip lv-warn">nghi {pct(s.score)}</span>}
                  {c.repairCount > 0 && <small className="muted">đã sửa {c.repairCount} lần</small>}
                </label>
                {on && (
                  <div className="part-detail">
                    <select aria-label={`Việc đã làm với ${c.tag}`} value={sel[c.tag].action} onChange={(e) => patch(c.tag, { action: e.target.value as "repair" | "replace" })}>
                      <option value="repair">Sửa / chỉnh / đóng lại</option>
                      <option value="replace">Thay thiết bị mới</option>
                    </select>
                    {sel[c.tag].action === "replace" && (
                      <>
                        <input placeholder="Model mới" maxLength={80} value={sel[c.tag].model} onChange={(e) => patch(c.tag, { model: e.target.value })} />
                        <input placeholder="Số seri" maxLength={80} value={sel[c.tag].serial} onChange={(e) => patch(c.tag, { serial: e.target.value })} />
                      </>
                    )}
                    <input placeholder="Ghi chú (tuỳ chọn)" maxLength={300} value={sel[c.tag].note} onChange={(e) => patch(c.tag, { note: e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <label htmlFor="rp-note">Nội dung sửa chữa</label>
        <textarea
          id="rp-note"
          required
          minLength={5}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Nguyên nhân và việc đã làm, ví dụ: bóng E2 cháy dây tóc, thay bóng LED 20 W, đo lại 220 V tại đui."
        />
        {diag?.canSelfTest && (
          <label className="part-check">
            <input type="checkbox" aria-label="Chạy tự kiểm tra sau khi lưu" checked={selfTest} disabled={!live} onChange={(e) => setSelfTest(e.target.checked)} />
            Chạy tự kiểm tra ngay sau khi lưu để xác nhận (bật lần lượt từng kênh)
          </label>
        )}
        {error && (
          <div className="notice lv-crit" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
            Hủy
          </button>
          <button className="btn primary" disabled={busy || note.trim().length < 5}>
            {busy ? <LoaderCircle className="spin" size={15} /> : <ClipboardCheck size={15} />} Lưu phiếu
          </button>
        </div>
      </form>
    </Modal>
  );
}
