export interface ApiResult<T> {
  ok: boolean;
  status: number;
  body: T & { error?: { code?: string; message?: string } };
}

export async function postJson<T = Record<string, unknown>>(url: string, body: unknown = {}): Promise<ApiResult<T>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let parsed: ApiResult<T>["body"];
  try {
    parsed = (await response.json()) as ApiResult<T>["body"];
  } catch {
    parsed = {} as ApiResult<T>["body"];
  }
  return { ok: response.ok, status: response.status, body: parsed };
}
