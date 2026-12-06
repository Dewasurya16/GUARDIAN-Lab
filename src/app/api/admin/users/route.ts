import { getUsersRepository } from "@/features/users/repository";
import { createChildLogger } from "@/lib/logger";
import { adminError, adminJson, guardAdminRequest } from "../guard";

export const runtime = "nodejs";

const logger = createChildLogger({ route: "/api/admin/users" });

export async function GET(request: Request) {
  const guard = await guardAdminRequest(request, { write: false });
  if (guard.error) return guard.error;
  try {
    const repo = getUsersRepository();
    return adminJson(guard.requestId, { users: await repo.list(), readOnly: repo.readOnly, selfId: guard.session.userId });
  } catch (error) {
    logger.error({ requestId: guard.requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to list users");
    return adminError(guard.requestId, 500, "INTERNAL_ERROR", "Daftar user gagal dimuat. Coba lagi.");
  }
}
