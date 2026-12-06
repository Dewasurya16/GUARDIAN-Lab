import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { NavigationProgress } from "@/components/layout/navigation-progress";
import { GUARDIAN_LOADER_SCRIPT } from "@/components/theme/guardian-loader-script";
import { ThemeProvider } from "@/components/theme/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "GUARDIANS Super App | Institutional Hybrid SOC",
  // Public metadata: describe the product, not the stack (the old text listed every backend component).
  description:
    "Platform operasi keamanan siber untuk analis SOC instansi: pemeriksaan tautan, berkas, dan keamanan server dalam satu ruang kerja.",
};

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("guardians-theme");var pref=p==="dark"||p==="light"||p==="system"?p:"light";var sysDark=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var m=pref==="system"?(sysDark?"dark":"light"):pref;var c=localStorage.getItem("guardians-theme-contrast")==="high"?"high":"standard";var tx=localStorage.getItem("guardians-theme-texture")==="off"?"off":"on";var r=document.documentElement;r.dataset.theme=m;r.dataset.themePref=pref;r.dataset.contrast=c;r.dataset.texture=tx;r.style.colorScheme=m;r.style.setProperty("--loader-scrim",m==="dark"?"rgba(10,9,8,0.55)":"rgba(18,30,24,0.55)");var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",m==="dark"?"#141312":"#f5f6f4");}var fav=document.querySelector('link[data-guardians-favicon="true"]');if(!fav){fav=document.createElement("link");fav.rel="icon";fav.type="image/svg+xml";fav.setAttribute("data-guardians-favicon","true");document.head.appendChild(fav);}fav.href=m==="dark"?"/brand/guardians-favicon-dark.svg":"/brand/guardians-favicon-light.svg";}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  // Set by src/middleware.ts; the CSP only lets inline scripts carrying it run. Browsers blank the
  // nonce attribute after parsing, so the scripts suppress React's attribute-mismatch warning.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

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
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <div
          id="loader-root"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: "" }}
        />
        <noscript
          dangerouslySetInnerHTML={{
            __html: "<style>#loader-root,#loader{display:none}</style>",
          }}
        />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: GUARDIAN_LOADER_SCRIPT }} />
        <ThemeProvider>
          <NavigationProgress />
          <div id="guardians-app-root">{children}</div>
        </ThemeProvider>
      </body>
    </html>
  );
}
