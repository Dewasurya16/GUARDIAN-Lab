import type { IdentityReport } from "@/features/identity-osint/types";
import { runPythonScanner, scanUsernameEngine, type MaigretOptions } from "./username-engine";
export type { MaigretOptions } from "./username-engine";
export const runMaigret = (username: string, signal?: AbortSignal) => runPythonScanner("Maigret", username, signal);
export const scanWithMaigret = (report: IdentityReport, options: MaigretOptions = {}) => scanUsernameEngine(report, "Maigret", options);
