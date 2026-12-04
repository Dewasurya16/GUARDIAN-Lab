/** Display only; refanged indicators must never become navigation links. */
export function defang(value: string): string {
  return value.replace(/\[\.\]|\(\.\)/g, ".").replace(/^https:/i, "hxxps:").replace(/^http:/i, "hxxp:").replace(/\./g, "[.]");
}
export function safeIndicatorLabel(value: string): string {
  const query = value.indexOf("?");
  const fragment = value.indexOf("#");
  const cut = Math.min(query < 0 ? value.length : query, fragment < 0 ? value.length : fragment);
  return defang(value.slice(0, cut)) + (cut < value.length ? " [query/fragmen disembunyikan]" : "");
}
