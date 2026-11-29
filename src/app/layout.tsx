import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/pwa/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Garmin FIT Analytics",
    template: "%s | Garmin FIT Analytics",
  },
  description:
    "Self-hosted, privacy-first multi-sport performance and Garmin biometric analytics platform.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FIT Analytics",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#090d16",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-[#090d16] text-slate-100 selection:bg-emerald-500/30">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
