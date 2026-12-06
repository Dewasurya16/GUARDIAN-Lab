import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  GUARDIANS_MONOLITH_PATHS,
  GuardiansLogo,
  GuardiansLogoMark,
} from "@/components/brand/guardians-logo";

describe("GUARDIANS Brand Logo (Concept A: Monolith G-Shield)", () => {
  it("renders Monolith G-Shield SVG using the adaptive theme accent token", () => {
    const markHtml = renderToStaticMarkup(createElement(GuardiansLogoMark, { size: 32 }));
    expect(markHtml).toContain('viewBox="0 0 64 64"');
    expect(markHtml).toContain("text-terracotta");
    expect(markHtml).toContain(GUARDIANS_MONOLITH_PATHS.body);
    expect(markHtml).toContain(GUARDIANS_MONOLITH_PATHS.prism);

    const lockupHtml = renderToStaticMarkup(
      createElement(GuardiansLogo, { size: "md", subtitle: "Hybrid SOC Command" }),
    );
    expect(lockupHtml).toContain("GUARDIANS");
    expect(lockupHtml).toContain("Hybrid SOC Command");
  });

  it("ships adaptive Light (#1E4635) and Dark (#B24F3F) SVG favicon and brand assets", () => {
    const appIcon = fs.readFileSync(path.join(process.cwd(), "src/app/icon.svg"), "utf8");
    expect(appIcon.toLowerCase()).toContain("#1e4635");
    expect(appIcon.toLowerCase()).toContain("#b24f3f");
    expect(appIcon).toContain("prefers-color-scheme: dark");

    const lightFavicon = fs.readFileSync(
      path.join(process.cwd(), "public/brand/guardians-favicon-light.svg"),
      "utf8",
    );
    const darkFavicon = fs.readFileSync(
      path.join(process.cwd(), "public/brand/guardians-favicon-dark.svg"),
      "utf8",
    );
    expect(lightFavicon).toContain("#1E4635");
    expect(darkFavicon).toContain("#B24F3F");

    const lightLogo = fs.readFileSync(
      path.join(process.cwd(), "public/brand/guardians-logo-light.svg"),
      "utf8",
    );
    const darkLogo = fs.readFileSync(
      path.join(process.cwd(), "public/brand/guardians-logo-dark.svg"),
      "utf8",
    );
    expect(lightLogo).toContain("#1E4635");
    expect(darkLogo).toContain("#B24F3F");
  });
});
