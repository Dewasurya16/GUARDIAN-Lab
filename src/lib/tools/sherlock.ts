import type { IdentityReport } from "@/features/identity-osint/types";
import { runPythonScanner, scanUsernameEngine, type MaigretOptions } from "./username-engine";
export const runSherlock = (username: string, signal?: AbortSignal) => runPythonScanner("Sherlock", username, signal);
export const scanWithSherlock = (report: IdentityReport, options: MaigretOptions = {}) => scanUsernameEngine(report, "Sherlock", options);
