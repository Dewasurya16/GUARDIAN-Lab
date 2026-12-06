import { describe, expect, it } from "vitest";
import { IMAGE_PYTHON, resolvePython, scannerSetupMessage } from "@/lib/tools/username-engine";

const only = (...files: string[]) => (file: string) => files.includes(file);

describe("scanner interpreter selection", () => {
  it("uses the configured interpreter when it exists", () => {
    expect(resolvePython(["/srv/venv/bin/python"], { cwd: "/app", platform: "linux", exists: only("/srv/venv/bin/python", IMAGE_PYTHON) })).toBe("/srv/venv/bin/python");
  });

  it("skips a configured path that is not on this host, e.g. a Windows path copied to a Linux server", () => {
    const python = resolvePython(["C:\\Project\\.venv-maigret\\Scripts\\python.exe"], { cwd: "/app", platform: "linux", exists: only(IMAGE_PYTHON) });
    expect(python).toBe(IMAGE_PYTHON);
  });

  it("prefers the project venv over the image venv, and falls back to the system interpreter", () => {
    expect(resolvePython([undefined, ""], { cwd: "/app", platform: "linux", exists: only("/app/.venv-maigret/bin/python", IMAGE_PYTHON) })).toBe("/app/.venv-maigret/bin/python");
    expect(resolvePython([undefined], { cwd: "/app", platform: "linux", exists: only() })).toBe("python3");
    expect(resolvePython([undefined], { cwd: "C:\\app", platform: "win32", exists: only() })).toBe("python.exe");
  });

  it("keeps a bare command name for PATH lookup", () => {
    expect(resolvePython(["python3.12"], { cwd: "/app", platform: "linux", exists: only() })).toBe("python3.12");
  });

  it("tells a missing interpreter apart from a missing package", () => {
    expect(scannerSetupMessage("Maigret", "PYTHON_NOT_FOUND")).toContain("interpreter Python tidak ditemukan");
    expect(scannerSetupMessage("holehe", "HOLEHE_NOT_INSTALLED")).toContain("requirements-maigret.txt");
    expect(scannerSetupMessage("holehe", "HOLEHE_NOT_INSTALLED")).toContain("check-osint-tools.mjs");
  });
});
