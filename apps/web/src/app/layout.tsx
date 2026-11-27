import type { Metadata } from "next";
import "./globals.css";
import { PlatformNav } from "./platform-nav";

export const metadata: Metadata = {
  title: "Forge — AI workspace",
  description: "A secure, provider-backed workspace for building software with AI.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <PlatformNav />
        {children}
      </body>
    </html>
  );
}
