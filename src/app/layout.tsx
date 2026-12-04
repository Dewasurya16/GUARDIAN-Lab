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

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("guardians-theme");var pref=p==="dark"||p==="light"||p==="system"?p:"light";var sysDark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var m=pref==="system"?(sysDark?"dark":"light"):pref;var c=localStorage.getItem("guardians-theme-contrast")==="high"?"high":"standard";var tx=localStorage.getItem("guardians-theme-texture")==="off"?"off":"on";var r=document.documentElement;r.dataset.theme=m;r.dataset.themePref=pref;r.dataset.contrast=c;r.dataset.texture=tx;r.style.colorScheme=m;var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",m==="dark"?"#141312":"#f5f6f4");}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="id"
      data-theme="light"
      data-theme-pref="light"
      data-contrast="standard"
      data-texture="on"
      suppressHydrationWarning
    >
      <head>
        <meta name="theme-color" content="#f5f6f4" />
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
