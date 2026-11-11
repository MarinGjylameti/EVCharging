import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./mobile.css";
import "./history.css";

export const metadata: Metadata = {
  title: "greencharge",
  applicationName: "greencharge",
  description: "Menaxhimi i rrjetit të karikimit elektrik",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="sq"><body>{children}</body></html>;
}
