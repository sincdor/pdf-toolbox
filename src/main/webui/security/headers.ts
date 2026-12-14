/** Deployment configuration and Cloudflare Pages headers. */
export function validateOrigins(site: string, app: string, production: boolean): void {
  const parse = (value: string) => {
    let url: URL;
    try { url = new URL(value); } catch { throw new Error(`Invalid origin: ${value}`); }
    if (url.origin !== value || !['http:', 'https:'].includes(url.protocol) || (production && url.protocol !== 'https:')) throw new Error(`Invalid origin: ${value}`);
    return url.origin;
  };
  if (parse(site) === parse(app)) throw new Error('Site and app must use distinct origins');
}
const common = `  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Strict-Transport-Security: max-age=31536000\n`;
export function appHeaders(): string {
  const csp = [`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `connect-src 'self'`, `img-src 'self' blob: data:`, `style-src 'self' 'unsafe-inline'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`].join('; ');
  return `/*\n  Content-Security-Policy: ${csp}\n${common}  X-Frame-Options: DENY\n  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Resource-Policy: same-origin\n  X-Robots-Tag: noindex, nofollow\n`;
}
export function siteHeaders(config: { enabled: boolean } = { enabled: false }): string {
  const ads = config.enabled;
  const csp = [`default-src 'self'`, `script-src 'self'${ads ? ' https://pagead2.googlesyndication.com https://fundingchoicesmessages.google.com https://securepubads.g.doubleclick.net' : ''}`, `style-src 'self'${ads ? " 'unsafe-inline'" : ''}`, `img-src 'self' data:${ads ? ' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com' : ''}`, `connect-src 'self'${ads ? ' https://pagead2.googlesyndication.com https://fundingchoicesmessages.google.com https://googleads.g.doubleclick.net' : ''}`, ads ? 'frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://fundingchoicesmessages.google.com' : "frame-src 'none'", `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`].join('; ');
  return `/*\n  Content-Security-Policy: ${csp}\n${common}  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n`;
}
