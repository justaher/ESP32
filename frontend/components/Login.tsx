"use client";
// Đăng nhập / đăng ký bằng Firebase Authentication (email + mật khẩu) và lối vào chế độ xem thử.
import { useState } from "react";
import type { FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  ArrowLeft,
  ArrowUpRight,
  Bolt,
  ChevronRight,
  LoaderCircle,
  Lock,
  RadioTower,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { auth, firebaseConfigured } from "../lib/firebase";
import { ThemeToggle } from "./ui";

export function Login({ onDemo, onBack }: { onDemo: () => void; onBack: () => void }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [registering, setRegistering] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (registering && password !== confirmation) {
      setError("Mật khẩu nhập lại chưa khớp.");
      return;
    }
    if (!firebaseConfigured) {
      setError("Chưa cấu hình Firebase. Bạn có thể dùng chế độ xem thử bên dưới.");
      return;
    }
    setBusy(true);
    try {
      if (registering) await createUserWithEmailAndPassword(auth(), email.trim(), password);
      else await signInWithEmailAndPassword(auth(), email.trim(), password);
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(
        code === "auth/email-already-in-use"
          ? "Email này đã có tài khoản. Hãy đăng nhập hoặc đặt lại mật khẩu."
          : code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements"
            ? "Mật khẩu chưa đủ mạnh. Dùng ít nhất 6 ký tự và đáp ứng chính sách mật khẩu của hệ thống."
            : code === "auth/invalid-email"
              ? "Địa chỉ email không hợp lệ."
              : code === "auth/operation-not-allowed"
                ? "Chức năng email/mật khẩu chưa được bật trong Firebase Authentication."
                : code === "auth/too-many-requests"
                  ? "Có quá nhiều yêu cầu. Vui lòng thử lại sau."
                  : code === "auth/network-request-failed"
                    ? "Không thể kết nối Firebase. Kiểm tra mạng."
                    : registering
                      ? "Không thể tạo tài khoản. Vui lòng thử lại hoặc kiểm tra cấu hình Firebase."
                      : "Email hoặc mật khẩu chưa đúng. Kiểm tra lại, hoặc bấm Quên mật khẩu.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    setError("");
    setNotice("");
    if (!firebaseConfigured) {
      setError("Chưa cấu hình Firebase.");
      return;
    }
    if (!email.trim()) {
      setError("Nhập email trước khi yêu cầu đặt lại mật khẩu.");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth(), email.trim());
      setNotice("Nếu email hợp lệ, hướng dẫn đặt lại mật khẩu sẽ được gửi đến hộp thư.");
    } catch {
      setError("Chưa gửi được yêu cầu. Kiểm tra email hoặc thử lại sau.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <section className="login-story">
        <div className="login-top">
          <button type="button" className="btn ghost small on-dark" onClick={onBack}>
            <ArrowLeft size={15} /> Trang giới thiệu
          </button>
        </div>
        <div className="login-copy">
          <span className="eyebrow">PowerGrid · giám sát tủ điện tòa nhà</span>
          <h1>Biết tủ điện nào đang chạy, ngay cả khi bạn không ở tòa nhà.</h1>
          <p>
            Điện áp, dòng điện, công suất và điện năng của tủ tổng và từng tầng, cảnh báo khi vượt ngưỡng, điều khiển
            cụm RTU từ xa ở chế độ AUTO.
          </p>
          <ul className="login-points">
            <li>
              <RadioTower size={16} /> ESP-NOW và LoRa 434 MHz, không kéo cáp mạng vào tủ
            </li>
            <li>
              <TriangleAlert size={16} /> Cảnh báo quá dòng, sụt áp, nhảy cầu dao tổng
            </li>
            <li>
              <Lock size={16} /> Gói tin ký HMAC-SHA256, khóa riêng từng thiết bị
            </li>
          </ul>
        </div>
        <p className="login-foot">Đồ án tốt nghiệp · HCMUTE · Khoa Đào tạo Quốc tế</p>
      </section>
      <section className="login-panel">
        <div className="login-tools">
          <ThemeToggle />
        </div>
        <div className="login-form">
          <span className="login-mark">
            <Bolt size={22} />
          </span>
          <h2>{registering ? "Tạo tài khoản" : "Đăng nhập"}</h2>
          <p className="muted">
            {registering ? "Đăng ký để theo dõi hệ thống tủ điện." : "Dùng tài khoản được cấp quyền giám sát."}
          </p>
          <form onSubmit={submit} className="form">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" required disabled={busy} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ban@congty.vn" />
            <div className="label-row">
              <label htmlFor="password">Mật khẩu</label>
              {!registering && (
                <button type="button" className="text-btn" disabled={busy} onClick={reset}>
                  Quên mật khẩu?
                </button>
              )}
            </div>
            <input
              id="password"
              type="password"
              autoComplete={registering ? "new-password" : "current-password"}
              required
              disabled={busy}
              minLength={registering ? 6 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu"
            />
            {registering && (
              <>
                <label htmlFor="password-confirmation">Nhập lại mật khẩu</label>
                <input id="password-confirmation" type="password" autoComplete="new-password" required disabled={busy} minLength={6} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} placeholder="Nhập lại mật khẩu" />
                <small className="muted">Tối thiểu 6 ký tự. Đăng ký thành công sẽ tự đăng nhập.</small>
              </>
            )}
            {error && (
              <div className="notice lv-crit" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <div className="notice lv-info" role="status">
                {notice}
              </div>
            )}
            <button className="btn primary block" disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={16} /> : null}
              {registering ? "Đăng ký tài khoản" : "Đăng nhập"} <ArrowUpRight size={16} />
            </button>
          </form>
          <p className="switch-auth">
            {registering ? "Đã có tài khoản?" : "Chưa có tài khoản?"}{" "}
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={() => {
                setRegistering(!registering);
                setPassword("");
                setConfirmation("");
                setError("");
                setNotice("");
              }}
            >
              {registering ? "Đăng nhập" : "Đăng ký"}
            </button>
          </p>
          <div className="divider">
            <span>hoặc</span>
          </div>
          <button type="button" className="btn block demo-btn" onClick={onDemo}>
            Xem thử bảng điều khiển với dữ liệu mô phỏng <ChevronRight size={16} />
          </button>
          <p className="login-secure">
            <ShieldCheck size={14} />
            {firebaseConfigured
              ? "Mật khẩu do Firebase Authentication quản lý, máy chủ không lưu mật khẩu."
              : "Chưa kết nối Firebase: chỉ dùng được chế độ xem thử."}
          </p>
        </div>
      </section>
    </div>
  );
}
