"use client";
// Lối vào: trang giới thiệu → đăng nhập (Firebase) → bảng điều khiển. "Xem thử" dùng mô phỏng, không cần phần cứng.
import { lazy, Suspense, useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import type { User } from "firebase/auth";
import { LoaderCircle } from "lucide-react";
import { auth, firebaseConfigured, liveSource } from "../lib/firebase";
import type { DemoSim } from "../lib/demo";
import type { DataSource } from "../lib/types";
import { Landing } from "../components/Landing";
import { Login } from "../components/Login";

// Bảng điều khiển (biểu đồ, mô phỏng, bộ khoanh vùng) tách thành chunk riêng: trang giới thiệu/đăng nhập
// tải nhanh hơn, chunk này được tải trước lúc rảnh để bấm "Xem demo"/đăng nhập vẫn mở ngay.
const loadDashboard = () => import("../components/Dashboard");
const Dashboard = lazy(() => loadDashboard().then((m) => ({ default: m.Dashboard })));

function Splash({ text }: { text: string }) {
  return (
    <div className="splash">
      <LoaderCircle className="spin" /> {text}
    </div>
  );
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!firebaseConfigured);
  const [demo, setDemo] = useState<{ sim: DemoSim; source: DataSource } | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  useEffect(() => {
    if (!firebaseConfigured) return;
    return onAuthStateChanged(auth(), (u) => {
      setUser(u);
      setAuthReady(true);
    });
  }, []);
  useEffect(() => {
    const preload = () => void loadDashboard().catch(() => {});
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(preload, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(preload, 1500);
    return () => clearTimeout(id);
  }, []);

  const leave = async () => {
    setLogoutError("");
    if (demo) {
      setDemo(null);
    } else {
      try {
        await signOut(auth());
      } catch {
        setLogoutError("Chưa đăng xuất được. Vui lòng thử lại.");
        return;
      }
    }
    history.replaceState(null, "", location.pathname);
    window.scrollTo(0, 0);
  };
  const startDemo = () => {
    void import("../lib/demo").then(({ DemoSim, createDemoSource }) => {
      const sim = new DemoSim();
      setDemo({ sim, source: createDemoSource(sim) });
      window.scrollTo(0, 0);
    });
  };

  if (!authReady) return <Splash text="Đang kiểm tra phiên đăng nhập…" />;
  if (demo)
    return (
      <Suspense fallback={<Splash text="Đang mở bảng điều khiển…" />}>
        <Dashboard key="demo" source={demo.source} sim={demo.sim} userLabel="Khách tham quan" onExit={leave} />
      </Suspense>
    );
  if (user)
    return (
      <Suspense fallback={<Splash text="Đang mở bảng điều khiển…" />}>
        {logoutError && <div className="notice lv-crit floating">{logoutError}</div>}
        <Dashboard key={user.uid} source={liveSource} userLabel={user.email ?? "Người vận hành"} onExit={leave} />
      </Suspense>
    );
  return showLogin ? (
    <Login onDemo={startDemo} onBack={() => setShowLogin(false)} />
  ) : (
    <Landing
      onDemo={startDemo}
      onLogin={() => {
        setShowLogin(true);
        window.scrollTo(0, 0);
      }}
    />
  );
}
