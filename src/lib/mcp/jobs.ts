import { randomBytes } from "node:crypto";
import type { ToolRunResult } from "./registry";

/**
 * In-memory jobs for long-running MCP tools (identity OSINT can take minutes).
 * Jobs belong to one user, expire after JOB_TTL_MS, and keep only the tool's own result.
 */
export interface Job {
  id: string;
  userId: string;
  tool: string;
  status: "running" | "done" | "failed";
  startedAt: number;
  finishedAt?: number;
  result?: ToolRunResult;
  error?: string;
}

export const JOB_TTL_MS = 30 * 60_000;
const MAX_JOBS = 500;
const MAX_RUNNING_PER_USER = 3;
const jobs = new Map<string, Job>();

function prune(now = Date.now()) {
  for (const [id, job] of jobs) if (now - job.startedAt > JOB_TTL_MS) jobs.delete(id);
  while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value!);
}

export function runningJobs(userId: string): number {
  return [...jobs.values()].filter(j => j.userId === userId && j.status === "running").length;
}

/** Start a job; returns null when the user already has too many running. */
export function startJob(userId: string, tool: string, work: () => Promise<ToolRunResult>): Job | null {
  prune();
  if (runningJobs(userId) >= MAX_RUNNING_PER_USER) return null;
  const job: Job = { id: `job_${randomBytes(9).toString("base64url")}`, userId, tool, status: "running", startedAt: Date.now() };
  jobs.set(job.id, job);
  void work().then(
    result => { job.status = "done"; job.result = result; job.finishedAt = Date.now(); },
    () => { job.status = "failed"; job.error = "Proses gagal. Coba lagi atau jalankan dari halaman modul."; job.finishedAt = Date.now(); },
  );
  return job;
}

/** A job is only visible to the user who started it. */
export function getJob(userId: string, id: string): Job | null {
  prune();
  const job = jobs.get(id);
  return job && job.userId === userId ? job : null;
}

/** Test helper. */
export function clearJobs() { jobs.clear(); }
