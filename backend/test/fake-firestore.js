// Firestore giả lập trong bộ nhớ, đủ cho các thao tác store.js dùng (không dùng cho chạy thật).
const isInc = (v) => v?.constructor?.name === "NumericIncrementTransform";
const copy = (v) => (v === undefined ? undefined : structuredClone(v));

function applyMerge(target, data) {
  const out = { ...(target || {}) };
  for (const [k, v] of Object.entries(data)) {
    if (isInc(v)) out[k] = (typeof out[k] === "number" ? out[k] : 0) + v.operand;
    else if (k.includes(".")) {
      const [a, ...rest] = k.split(".");
      out[a] = applyMerge(out[a], { [rest.join(".")]: v });
    } else out[k] = copy(v);
  }
  return out;
}

export function fakeFirestore() {
  const data = new Map(); // "col/id" -> object
  let auto = 0;
  // Đếm lượt đọc/ghi tính phí (truy vấn rỗng vẫn tính 1 lượt đọc như Firestore thật); listener không tính.
  const stats = { reads: 0, writes: 0 };
  const listeners = new Set();
  let notifyQueued = false;
  function notify() {
    if (notifyQueued) return;
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      for (const l of listeners) l();
    });
  }
  const snap = (path, value) => ({
    id: path.split("/")[1],
    exists: value !== undefined,
    data: () => copy(value),
    ref: docRef(path),
  });
  function docRef(path) {
    return {
      path,
      id: path.split("/")[1],
      get: async () => {
        stats.reads++;
        return snap(path, data.get(path));
      },
      set: async (v, opt) => write(path, v, opt),
      update: async (v) => write(path, v, { merge: true, mustExist: true }),
    };
  }
  function write(path, v, opt = {}) {
    if (opt.mustExist && !data.has(path)) throw new Error("NOT_FOUND " + path);
    data.set(path, opt.merge ? applyMerge(data.get(path), v) : applyMerge({}, v));
    stats.writes++;
    notify();
  }
  function query(col, filters = [], order = null, lim = Infinity) {
    const q = {
      where: (f, op, v) => query(col, [...filters, [f, op, v]], order, lim),
      orderBy: (f, dir = "asc") => query(col, filters, [f, dir], lim),
      limit: (n) => query(col, filters, order, n),
      async get() {
        const result = run();
        stats.reads += Math.max(1, result.docs.length);
        return result;
      },
      onSnapshot(next) {
        const listener = () => next(run());
        listeners.add(listener);
        queueMicrotask(listener);
        return () => listeners.delete(listener);
      },
    };
    function run() {
      let docs = [...data.entries()]
        .filter(([p]) => p.startsWith(col + "/"))
        .map(([p, v]) => snap(p, v))
        .filter((d) =>
          filters.every(([f, op, v]) => {
            const x = d.data()[f];
            return op === "==" ? x === v : op === ">=" ? x >= v : op === "<=" ? x <= v : false;
          }),
        );
      if (order) docs.sort((a, b) => (a.data()[order[0]] < b.data()[order[0]] ? -1 : 1) * (order[1] === "desc" ? -1 : 1));
      docs = docs.slice(0, lim);
      return { docs, size: docs.length };
    }
    return q;
  }
  const db = {
    data,
    stats,
    collection: (col) => ({
      doc: (id) => docRef(`${col}/${id ?? "auto" + ++auto}`),
      ...query(col),
    }),
    async runTransaction(fn) {
      const writes = [];
      let wrote = false;
      const tx = {
        async get(refOrQuery) {
          if (wrote) throw new Error("Firestore: reads must come before writes in a transaction");
          return refOrQuery.path ? refOrQuery.get() : refOrQuery.get();
        },
        async getAll(...refs) {
          if (wrote) throw new Error("Firestore: reads must come before writes in a transaction");
          return Promise.all(refs.map((r) => r.get()));
        },
        set(ref, v, opt) {
          wrote = true;
          writes.push(() => write(ref.path, v, opt));
        },
        update(ref, v) {
          wrote = true;
          writes.push(() => write(ref.path, v, { merge: true, mustExist: true }));
        },
        delete(ref) {
          wrote = true;
          writes.push(() => {
            data.delete(ref.path);
            stats.writes++;
            notify();
          });
        },
      };
      const result = await fn(tx);
      for (const w of writes) w();
      return result;
    },
  };
  return db;
}
