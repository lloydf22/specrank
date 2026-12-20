/**
 * Base URL for links we hand out (candidate invitations). Uses NEXT_PUBLIC_APP_URL when it is a real http(s) address;
 * otherwise (unset, or still a placeholder such as FILL_ME_IN) falls back to the address the request came in on,
 * so a misconfigured variable can never produce a broken link.
 */
export function appBaseUrl(requestUrl: string, configured: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  const v = (configured ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/i.test(v)) return v;
  return new URL(requestUrl).origin;
}
