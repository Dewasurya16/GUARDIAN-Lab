import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "GUARDIANS Super App | Institutional Hybrid SOC",
  description:
    "Platform operasi keamanan siber hybrid dengan isolasi data lokal Ollama, orkestrator LangGraph.js, BullMQ, dan Supabase RLS.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
