// Resolved the way a browser would, so "/\evil.com" and "/\t/evil.com" count
// as leaving the site.
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  const base = "http://this.site";
  const url = new URL(value, base);
  return url.origin === base ? url.pathname + url.search : "/";
}
