import type { VercelConfig } from '@vercel/config/v1';
import { appHeaders, siteHeaders } from './headers';
import { parseHeaders } from './parse.mjs';
import { adConfig } from '../site/adConfig';

export function deployment(target: 'site' | 'app', env: NodeJS.ProcessEnv) {
  if (env.DEPLOY_TARGET !== target) throw new Error(`Expected DEPLOY_TARGET=${target}. Check the project root.`);
  const policy = parseHeaders(target === 'app' ? appHeaders() : siteHeaders(adConfig(env)));
  if (env.VERCEL_ENV !== 'production') policy['X-Robots-Tag'] = 'noindex, nofollow';
  const rule = (source: string, values: Record<string, string>) => ({
    source, headers: Object.entries(values).map(([key, value]) => ({ key, value })),
  });
  const headers = [
    rule('/(.*)', { ...policy, 'Cache-Control': 'public, max-age=0, must-revalidate' }),
    rule('/assets/(.*)', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    rule('/(.*)\\.wasm', { 'Content-Type': 'application/wasm' }),
    rule('/(.*)\\.(bin|spm|gz)', { 'Content-Type': 'application/octet-stream' }),
    rule('/(.*)\\.(js|mjs)', { 'Content-Type': 'text/javascript; charset=utf-8' }),
  ];
  return { headers } satisfies VercelConfig;
}
