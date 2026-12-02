import test from "node:test";
import assert from "node:assert/strict";
import {
  cabinetModel,
  processSample,
  startSelfTest,
  selfTestStartCommands,
  selfTestTimeout,
  offlineFault,
  diagnose,
  onReplaced,
  verifyAdvance,
  qOf,
} from "../src/diagnosis.js";

const t0 = Date.parse("2026-11-25T08:00:00Z");
const at = (k) => new Date(t0 + k * 5000).toISOString();
const U = 228;
// Mẫu đo tổng hợp từ P (W) và Q (var) như PZEM đo: I = S / U.
const sample = (k, p, q, relays) => ({ timestamp: at(k), voltage: U, current: Math.hypot(p, q) / U, powerW: p, relays });
const tanpf = (pf) => Math.tan(Math.acos(pf));
// Tủ tầng 1: nền U1 10 W (PF 0,6), đèn 20 W (PF 1), quạt 45 W (PF 0,8).
const DB1 = { base: [10, 10 * tanpf(0.6)], loads: [[20, 0], [20, 0], [45, 45 * tanpf(0.8)], [45, 45 * tanpf(0.8)]] };
// Tủ RTU: nền U2 18 W; K1 = U3 3 + bơm 2×14 (PF 0,6) + quạt 2×38 (PF 0,75) + sò 2×162 (PF 0,6); K2 = M5 60 W (PF 0,8).
const k1Parts = { U3: [3, 3 * tanpf(0.6)], pumps: [28, 28 * tanpf(0.6)], fans: [76, 76 * tanpf(0.75)], tec: [162, 162 * tanpf(0.6)] };
const K1 = [3 + 28 + 76 + 324, k1Parts.U3[1] + k1Parts.pumps[1] + k1Parts.fans[1] + 2 * k1Parts.tec[1]];
const RTU = { base: [18, 18 * tanpf(0.6)], loads: [[0, 0], [0, 0], [0, 0], [0, 0], K1, [60, 60 * tanpf(0.8)]] };
/** Mẫu của tủ theo trạng thái relay; `minus` = [P, Q] bị mất do hỏng. */
function cab(def, k, relays, minus = [0, 0]) {
  let p = def.base[0],
    q = def.base[1];
  def.loads.forEach(([lp, lq], i) => {
    if (relays[i]) {
      p += lp;
      q += lq;
    }
  });
  return sample(k, p - minus[0], q - minus[1], relays);
}
function run(model, list, state = {}) {
  let prev = null,
    res = { state, faults: [], commands: [] };
  for (const s of list) {
    res = processSample(model, res.state, prev, s);
    prev = s;
  }
  return res;
}
const db1 = cabinetModel("cabinet-1");
const rtu = cabinetModel("cabinet-2");
const main = cabinetModel("cabinet-main");
const OFF = [false, false, false, false];
const ON = [true, true, true, true];

test("Q is computed from U, I and P like the PZEM reports it", () => {
  assert.ok(Math.abs(qOf(sample(0, 45, 33.75, OFF)) - 33.75) < 0.01);
});

test("learns a lamp signature from an on-step and flags a lamp that draws nothing (E1 on the same MCB is fine, so Q2 is cleared)", () => {
  const E1 = [true, false, false, false];
  const E12 = [true, true, false, false];
  const r = run(db1, [cab(DB1, 0, OFF), cab(DB1, 1, E1, [20, 0]), cab(DB1, 2, E1), cab(DB1, 3, E12, [20, 0]), cab(DB1, 4, E12, [20, 0])]);
  assert.equal(r.state.units.E1.sig.p, 20);
  assert.equal(r.state.units.E1.last.verdict, "ok");
  assert.equal(r.state.units.E2.dead, true);
  const f = r.faults.find((x) => x.code === "unit_dead_E2");
  assert.ok(f, "unit_dead_E2");
  assert.equal(f.suspects[0].tag, "E2");
  assert.ok(!f.suspects.some((s) => s.tag === "Q2"));
  assert.ok(f.suspects.some((s) => s.tag === "A2"), "kênh relay vẫn bị nghi");
});

test("a replaced lamp clears the fault on the next good on-step and relearns its signature", () => {
  const E2 = [false, true, false, false];
  let r = run(db1, [cab(DB1, 0, OFF), cab(DB1, 1, E2, [20, 0]), cab(DB1, 2, E2, [20, 0])]);
  assert.equal(r.state.units.E2.dead, true);
  const st = onReplaced(db1, r.state, ["E2"]);
  // Bóng mới là LED 9 W: vẫn được nhận làm chữ ký mới.
  r = run(db1, [cab(DB1, 3, OFF), cab(DB1, 4, E2, [20, 0]), cab(DB1, 5, E2, [11, 0])], st);
  assert.equal(r.state.units.E2.dead, false);
  assert.equal(r.state.units.E2.sig.p, 9);
  assert.ok(!r.faults.some((f) => f.code.startsWith("unit_")));
});

test("an unexplained 45 W / 34 var drop points at a fan (M1 or M2), not at a lamp or the fan branch MCB", () => {
  const fan = DB1.loads[2];
  const r = run(db1, [cab(DB1, 0, ON), cab(DB1, 1, ON), cab(DB1, 2, ON, fan), cab(DB1, 3, ON, fan), cab(DB1, 4, ON, fan), cab(DB1, 5, ON, fan)]);
  const f = r.faults.find((x) => x.code === "load_drop");
  assert.ok(f, "load_drop");
  const tags = f.suspects.map((s) => s.tag);
  assert.deepEqual(tags.slice(0, 2).sort(), ["M1", "M2"]);
  assert.ok(!tags.includes("Q3"), "Q3 nuôi 90 W, không khớp 45 W");
});

test("losing 40 W with no reactive change = both lamps = branch MCB Q2 (a 45 W fan would also drop ~34 var)", () => {
  const r = run(db1, [cab(DB1, 0, ON), cab(DB1, 1, ON, [40, 0]), cab(DB1, 2, ON, [40, 0]), cab(DB1, 3, ON, [40, 0]), cab(DB1, 4, ON, [40, 0])]);
  const f = r.faults.find((x) => x.code === "load_drop");
  assert.ok(f, "load_drop");
  assert.equal(f.suspects[0].tag, "Q2");
});

test("RTU: one TEC dropping out of the K1 group is identified (TEC1/TEC2, not the whole U5)", () => {
  const R = [true, false, false, false, true, false];
  const tec = k1Parts.tec;
  const r = run(rtu, [cab(RTU, 0, R), cab(RTU, 1, R), cab(RTU, 2, R, tec), cab(RTU, 3, R, tec), cab(RTU, 4, R, tec)]);
  const f = r.faults.find((x) => x.code === "load_drop");
  assert.ok(f);
  assert.deepEqual(f.suspects.slice(0, 2).map((s) => s.tag).sort(), ["TEC1", "TEC2"]);
});

test("RTU: command without contactor feedback blames the AUTO/MAN switch first; if the load still draws power, the opto", () => {
  const R = [true, false, false, false, false, false];
  let r = run(rtu, [cab(RTU, 0, R), cab(RTU, 1, R)]);
  let f = r.faults.find((x) => x.code === "no_run_K1");
  assert.equal(f.suspects[0].tag, "SA");
  const extra = [-K1[0], -K1[1]]; // tải K1 vẫn chạy dù opto báo nhả
  r = run(rtu, [cab(RTU, 0, R, extra), cab(RTU, 1, R, extra)]);
  f = r.faults.find((x) => x.code === "no_run_K1");
  assert.equal(f.suspects[0].tag, "A5");
});

test("main cabinet status bits create Q0-trip and SPD faults with suspects", () => {
  const r = run(main, [sample(0, 600, 300, [false, true, true, false])]);
  assert.deepEqual(r.faults.map((f) => f.code).sort(), ["q0_tripped", "spd_fault"]);
  assert.equal(r.faults.find((f) => f.code === "spd_fault").suspects[0].tag, "FA1");
});

test("self-test switches every channel off, then each one on alone, finds the dead fan and restores the original state", () => {
  const relays = [true, false, true, true];
  let st = { test: startSelfTest(db1, relays, "kt@x", at(0)) };
  assert.deepEqual(selfTestStartCommands(db1).map((c) => c.state), [false, false, false, false]);
  const r = [...relays];
  for (const c of selfTestStartCommands(db1)) r[c.channel] = c.state; // backend gửi lệnh tắt hết khi bắt đầu
  let prev = null;
  let k = 1;
  const sent = [];
  for (let guard = 0; guard < 60 && st.test.status === "running"; guard++) {
    const s = cab(DB1, k++, [...r], r[3] ? DB1.loads[3] : [0, 0]); // M2 hỏng: không tiêu thụ
    const res = processSample(db1, st, prev, s);
    prev = s;
    st = res.state;
    for (const c of res.commands) {
      sent.push(c);
      r[c.channel] = c.state;
    }
  }
  assert.equal(st.test.status, "done");
  assert.deepEqual(
    st.test.results.map((x) => [x.unit, x.verdict]),
    [["E1", "ok"], ["E2", "ok"], ["M1", "ok"], ["M2", "dead"]],
  );
  assert.deepEqual(sent.slice(-4).map((c) => c.state), [true, false, true, true]);
  assert.equal(st.units.M2.dead, true);
  assert.equal(st.units.M1.sig.p, 45);
  assert.equal(st.base.p, 10);
});

test("self-test fails cleanly and restores when the cabinet never confirms the off command", () => {
  const st = { test: startSelfTest(rtu, [true, true, false, false, true, true], "kt@x", at(0)) };
  const cmds = selfTestTimeout(rtu, st, at(20));
  assert.equal(st.test.status, "failed");
  assert.deepEqual(cmds, [{ channel: 0, state: true }, { channel: 1, state: true }]);
});

test("offline fault blames Q0 of the MSB when it reports a trip, otherwise the cabinet breaker after a switch-on", () => {
  let f = offlineFault(db1, { online: true, closed: false, tripped: true, voltage: 228 }, false);
  assert.equal(f.suspects[0].tag, "Q0");
  assert.equal(f.suspects[0].cabinetId, "cabinet-main");
  f = offlineFault(db1, { online: true, closed: true, tripped: false, voltage: 228 }, false, { unit: "M1", label: "Quạt M1", c: 44, e: 45, verdict: "ok", at: at(0) });
  assert.equal(f.suspects[0].tag, "Q1");
  f = offlineFault(main, null, true);
  assert.equal(f.suspects[0].tag, "LUOI");
});

test("diagnose merges suspects and reports learned signatures; verifyAdvance needs 3 normal samples", () => {
  const E1 = [true, false, false, false];
  const r = run(db1, [cab(DB1, 0, OFF), cab(DB1, 1, E1, [20, 0]), cab(DB1, 2, E1)]);
  const d = diagnose(db1, r.state, cab(DB1, 2, E1), [
    { severity: "critical", suspects: [{ cabinetId: "cabinet-1", tag: "E2", name: "", score: 0.6, reason: "a", test: "" }] },
    { severity: "warning", suspects: [{ cabinetId: "cabinet-1", tag: "E2", name: "", score: 0.5, reason: "b", test: "" }] },
  ]);
  assert.equal(d.units.find((u) => u.tag === "E1").learned, true);
  assert.equal(d.expectedW, 30);
  assert.equal(d.suspects[0].score, 0.76);
  const st = { verify: { repairId: "r", since: at(0), streak: 0 } };
  assert.equal(verifyAdvance(st, true), false);
  assert.equal(verifyAdvance(st, true), false);
  assert.equal(verifyAdvance(st, true), true);
  assert.equal(verifyAdvance({ verify: { repairId: "r", since: at(0), streak: 2 } }, false), false);
});

test("no false alarm while everything runs at its rated signature, and none during normal switching", () => {
  const seq = [OFF, OFF, [true, false, false, false], [true, false, false, false], [true, true, false, false], [true, true, false, false], ON, ON, ON, ON, [false, true, true, true], [false, true, true, true], OFF, OFF];
  let prev = null,
    st = {};
  seq.forEach((rel, k) => {
    const s = cab(DB1, k, rel);
    const res = processSample(db1, st, prev, s);
    assert.deepEqual(res.faults, [], `mẫu ${k}`);
    st = res.state;
    prev = s;
  });
  // Bật 2 quạt cùng lúc không tách được bậc nhảy nên chỉ học được E1, E2.
  assert.deepEqual(Object.keys(st.units).sort(), ["E1", "E2"]);
});
