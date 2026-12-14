import { afterEach, expect, it, vi } from 'vitest';
import { deployment } from '../security/deployment';
import { buildOrigins } from '../security/origins';

const prod = { VITE_SITE_URL: 'https://www.example.org', VITE_APP_ORIGIN: 'https://app.example.org' };
const local = { VITE_SITE_URL: 'http://localhost:10192', VITE_APP_ORIGIN: 'http://localhost:10191', VITE_LOCAL_PREVIEW: 'true' };
afterEach(() => vi.unstubAllEnvs());

it('only allows the HTTP exception for local previews', () => {
  vi.stubEnv('VERCEL_ENV', undefined);
  expect(buildOrigins('app', local).app).toBe(local.VITE_APP_ORIGIN);
  expect(() => buildOrigins('site', { ...local, VITE_SITE_URL: 'http://other.example' })).toThrow();
  vi.stubEnv('VERCEL_ENV', 'production');
  expect(() => buildOrigins('app', local)).toThrow();
  expect(() => buildOrigins('site', {})).toThrow();
  expect(buildOrigins('site', prod).site).toBe(prod.VITE_SITE_URL);
});

it('pairs branch aliases in both directions and never defaults to production', () => {
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('VERCEL_BRANCH_URL', 'this.vercel.app');
  vi.stubEnv('VERCEL_RELATED_PROJECTS', JSON.stringify([{ preview: { branch: 'peer.vercel.app' } }]));
  expect(buildOrigins('site', prod).app).toBe('https://peer.vercel.app');
  expect(buildOrigins('app', prod).site).toBe('https://peer.vercel.app');
  vi.stubEnv('VERCEL_RELATED_PROJECTS', undefined);
  vi.stubEnv('PREVIEW_SITE_URL', undefined);
  expect(() => buildOrigins('site', prod)).toThrow(/Related Projects/);
  vi.stubEnv('PREVIEW_SITE_URL', 'https://site.test');
  vi.stubEnv('PREVIEW_APP_ORIGIN', 'https://app.test');
  expect(buildOrigins('site', prod).app).toBe('https://app.test');
});

it('isolates Vercel policies, indexing and caching', () => {
  const policy = (target: 'app' | 'site', environment: string) =>
    deployment(target, { DEPLOY_TARGET: target, VERCEL_ENV: environment }).headers;
  expect(() => deployment('site', { DEPLOY_TARGET: 'app' })).toThrow();
  expect(policy('app', 'production')[0].headers).toContainEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
  expect(JSON.stringify(policy('site', 'production'))).not.toContain('noindex');
  expect(JSON.stringify(policy('site', 'preview'))).toContain('noindex');
  const immutable = policy('app', 'production').filter(rule => JSON.stringify(rule).includes('immutable'));
  expect(immutable.map(rule => rule.source)).toEqual(['/assets/(.*)']);
});
