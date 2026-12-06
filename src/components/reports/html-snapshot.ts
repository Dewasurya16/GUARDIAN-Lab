/**
 * Turns a rendered report into one self-contained, script-free HTML file, for reports that are
 * printed by the browser rather than built with jsPDF. The file opens offline: styles are inlined,
 * same-origin images and canvases become data URIs, and web fonts are dropped (opening the
 * attachment must not call back to the GUARDIANS server).
 */

const REMOVED_SELECTOR = "script, noscript, iframe, object, embed, template, button, .no-print, [data-email-exclude]";

function collectCss(): string {
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet, its rules are not readable
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSFontFaceRule) continue;
      parts.push(rule.cssText);
    }
  }
  return parts.join("\n").replace(/<\/style/gi, "<\\/style");
}

async function toDataUri(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function stripActiveAttributes(root: Element) {
  for (const element of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (name.startsWith("on") || ((name === "href" || name === "src" || name === "action") && value.startsWith("javascript:"))) {
        element.removeAttribute(attribute.name);
      }
    }
  }
}

/** Tailwind's `hidden print:block` headers only show on paper; the snapshot is the paper. */
function revealPrintOnly(root: Element) {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("[class*='print:']"))) {
    if (/\bprint:(block|flex|grid|inline|inline-block|table)\b/.test(element.className)) {
      element.classList.remove("hidden");
    }
  }
}

function escapeText(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
}

export async function buildHtmlSnapshot(source: HTMLElement, title: string): Promise<string> {
  const clone = source.cloneNode(true) as HTMLElement;

  // Canvases clone empty, so copy their pixels from the live element by position.
  const liveCanvases = Array.from(source.querySelectorAll("canvas"));
  Array.from(clone.querySelectorAll("canvas")).forEach((canvas, index) => {
    const live = liveCanvases[index];
    let dataUrl: string | null = null;
    try {
      dataUrl = live ? live.toDataURL("image/png") : null;
    } catch {
      dataUrl = null; // tainted canvas
    }
    if (!dataUrl) {
      canvas.remove();
      return;
    }
    const image = document.createElement("img");
    image.src = dataUrl;
    image.alt = canvas.getAttribute("aria-label") ?? "";
    image.style.maxWidth = "100%";
    canvas.replaceWith(image);
  });

  clone.querySelectorAll(REMOVED_SELECTOR).forEach((element) => element.remove());
  revealPrintOnly(clone);

  await Promise.all(
    Array.from(clone.querySelectorAll("img")).map(async (image) => {
      image.removeAttribute("srcset");
      const src = image.getAttribute("src") ?? "";
      if (src.startsWith("data:")) return;
      const absolute = new URL(src, window.location.href);
      const inlined = absolute.origin === window.location.origin ? await toDataUri(absolute.href) : null;
      if (inlined) image.setAttribute("src", inlined);
      else image.remove();
    }),
  );

  stripActiveAttributes(clone);

  const htmlClass = escapeText(document.documentElement.className);
  const bodyClass = escapeText(document.body.className);
  const theme = document.documentElement.dataset.theme;
  const themeAttribute = theme ? ` data-theme="${escapeText(theme)}"` : "";

  return [
    "<!DOCTYPE html>",
    `<html lang="id" class="${htmlClass}"${themeAttribute}>`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(title)}</title>`,
    `<style>${collectCss()}</style>`,
    "</head>",
    `<body class="${bodyClass}">`,
    clone.outerHTML,
    "</body>",
    "</html>",
  ].join("\n");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  // Chunked so String.fromCharCode never receives more arguments than the engine allows.
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/** File names the server accepts: letters, digits, dot, dash and underscore only. */
export function safeReportFileName(base: string, extension: "pdf" | "html"): string {
  const cleaned = base.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").replace(/^[_.]+|[_.]+$/g, "").slice(0, 110);
  return `${cleaned || "Laporan_GUARDIANS"}.${extension}`;
}
