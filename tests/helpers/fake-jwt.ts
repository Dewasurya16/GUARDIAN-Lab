/** An unsigned JWT-shaped token: the session code only decodes the payload, the server checks the signature. */
export function fakeAccessToken(payload: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(payload)}.signature`;
}
