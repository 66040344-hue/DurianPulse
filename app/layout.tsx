import "@fontsource/anuphan/300.css";
import "@fontsource/anuphan/400.css";
import "@fontsource/anuphan/500.css";
import "@fontsource/anuphan/600.css";
import "@fontsource/anuphan/700.css";
import "./globals.css";
import { APP_NAME } from "@/lib/brand";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = { title: APP_NAME, description: "รายงานสภาพอากาศและวิเคราะห์สำหรับสวนทุเรียน" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1f4d36" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
