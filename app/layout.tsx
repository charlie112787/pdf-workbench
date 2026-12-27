import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "紙頁工坊｜PDF 編排工作台",
  description: "在瀏覽器本機合併多份 PDF、調整文件與頁面順序，完成後直接匯出。",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant">
      <body className="antialiased">{children}</body>
    </html>
  );
}
