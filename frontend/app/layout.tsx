import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./powergrid.css";
import "./landing.css";

// Be Vietnam Pro: thiết kế cho tiếng Việt (dấu chồng rõ ràng). JetBrains Mono: chữ số đều cho số đo.
const sans = Be_Vietnam_Pro({
  variable: "--font-sans",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});
const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f4f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1017" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: "PowerGrid | Giám sát tủ điện tòa nhà",
  description:
    "Giám sát không dây tủ tổng và các tủ tầng của tòa nhà: điện áp, dòng điện, công suất, điện năng, cảnh báo sự cố và điều khiển từ xa. Đồ án tốt nghiệp HCMUTE.",
  openGraph: {
    title: "PowerGrid | Giám sát tủ điện tòa nhà",
    description: "Giám sát thiết bị, điện năng và sự cố của tủ điện tòa nhà trong một màn hình.",
    images: ["/og.png"],
    locale: "vi_VN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PowerGrid | Giám sát tủ điện tòa nhà",
    description: "Giám sát thiết bị, điện năng và sự cố của tủ điện tòa nhà trong một màn hình.",
    images: ["/og.png"],
  },
};

// Áp giao diện sáng/tối đã chọn trước khi vẽ trang (tránh nháy màu).
const themeScript = `try{var t=localStorage.getItem("pg-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
