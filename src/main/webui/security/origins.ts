import { relatedProjects } from '@vercel/related-projects';
import { validateOrigins } from './headers';

export function buildOrigins(target: 'app' | 'site', env: Record<string, string>) {
  let site = env.VITE_SITE_URL || '';
  let app = env.VITE_APP_ORIGIN || '';
  if (process.env.VERCEL_ENV === 'preview') {
    // Never implicitly reuse production VITE_* values for a branch.
    const peer = relatedProjects({ noThrow: true })[0]?.preview?.branch;
    const own = process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
    if (peer && own) {
      site = 'https://' + (target === 'site' ? own : peer);
      app = 'https://' + (target === 'app' ? own : peer);
    } else {
      site = process.env.PREVIEW_SITE_URL || '';
      app = process.env.PREVIEW_APP_ORIGIN || '';
      if (!site || !app) throw new Error('Configure Related Projects or PREVIEW_SITE_URL and PREVIEW_APP_ORIGIN');
    }
  }
  const local = !process.env.VERCEL_ENV && env.VITE_LOCAL_PREVIEW === 'true';
  validateOrigins(site, app, !local);
  if (local && [site, app].some(value => new URL(value).hostname !== 'localhost')) {
    throw new Error('Local preview requires localhost origins');
  }
  return { site, app };
}
