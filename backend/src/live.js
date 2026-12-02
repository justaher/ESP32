// Bản sao trong bộ nhớ của các collection/truy vấn nhỏ, giữ đồng bộ bằng Firestore onSnapshot.
// Listener chỉ tính phí đọc cho tài liệu THAY ĐỔI (lần đầu đọc cả tập), nên /api/bootstrap (10 s/lần mỗi
// trình duyệt), lệnh relay (MASTER hỏi 1 s/lần mỗi tủ) và vòng quét 15 s không còn tốn lượt đọc.
// Khi listener lỗi/chưa sẵn sàng, store tự quay về truy vấn trực tiếp nên kết quả không đổi.

const RETRY_MS = 30000;

export function liveView(query, { name = "view", log = console } = {}) {
  let docs = new Map();
  let ready = false;
  let stopped = false;
  let unsubscribe = null;
  let timer = null;
  function start() {
    unsubscribe = query.onSnapshot(
      (snap) => {
        docs = new Map(snap.docs.map((d) => [d.id, d.data()]));
        ready = true;
      },
      (error) => {
        ready = false;
        unsubscribe = null;
        log.error?.(`Firestore listener ${name} lỗi: ${error.code || error.message}. Thử lại sau ${RETRY_MS / 1000} s.`);
        if (!stopped) {
          timer = setTimeout(start, RETRY_MS);
          timer.unref?.();
        }
      },
    );
  }
  start();
  return {
    get ready() {
      return ready;
    },
    /** Bản sao (người dùng có thể sửa thoải mái) của [id, data] theo thứ tự truy vấn. */
    entries: () => [...docs.entries()].map(([id, data]) => [id, structuredClone(data)]),
    get: (id) => (docs.has(id) ? structuredClone(docs.get(id)) : undefined),
    has: (id) => docs.has(id),
    stop() {
      stopped = true;
      clearTimeout(timer);
      unsubscribe?.();
      ready = false;
    },
  };
}
