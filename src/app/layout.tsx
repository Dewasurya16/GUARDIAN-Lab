import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NavigationProgress } from "@/components/layout/navigation-progress";
import { ThemeProvider } from "@/components/theme/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "GUARDIANS Super App | Institutional Hybrid SOC",
  description:
    "Platform operasi keamanan siber hybrid dengan isolasi data lokal Ollama, orkestrator LangGraph.js, BullMQ, dan Supabase RLS.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("guardians-theme");var m=t==="light"?"light":"dark";document.documentElement.dataset.theme=m;document.documentElement.style.colorScheme=m;}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="id" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <NavigationProgress />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
