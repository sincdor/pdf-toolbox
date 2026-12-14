import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { guidesBase, pageMeta, pageText, pages, renderNotFound, renderPage, sitemap } from '../../site/generator';
import { toolOrder, guideOrder } from '../../site/content';
import { SITE_UPDATED } from '../../site/strings';
import { matchesTool } from './toolSearch';
import { toolRegistry } from './toolRegistry';
import { parseEmbedParams } from './embed';

const decode = (value: string) => value
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

describe('public site', () => {
  const all = pages(), base = 'https://site.example';
  it('generates unique and complete pages and a complete sitemap', () => {
    const titles = new Set<string>(), descriptions = new Set<string>();
    for (const page of all) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const title = html.match(/<title>(.*?)<\/title>/)?.[1];
      expect(title).toBeTruthy(); expect(titles.has(title!)).toBe(false); titles.add(title!);
      expect(html).toContain('<link rel="icon" href="data:image/svg+xml,');
      expect(html).toContain('<meta name="description"'); expect(html).toContain('<h1>');
      const description = html.match(/<meta name="description" content="(.*?)">/)?.[1];
      expect(description).toBeTruthy(); expect(descriptions.has(description!)).toBe(false); descriptions.add(description!);
      expect(html).toContain(`<meta property="og:title" content="${title}">`);
      expect(html).toContain(`<meta property="og:description" content="${description}">`);
      expect(html).toContain(`<meta property="og:url" content="${base}${page.path}">`);
      expect(html).toContain(`<meta property="og:image" content="${base}/og-${page.lang}.png">`);
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(html).toContain(`<meta property="og:locale" content="${page.lang === 'pt' ? 'pt_PT' : 'en_US'}">`);
      expect(html).toContain(`rel="canonical" href="${base}${page.path}"`);
      expect(html).toContain('hreflang="pt"'); expect(html).toContain('hreflang="en"');
      expect(html.match(/application\/ld\+json/g)).toHaveLength(page.home ? 4 : page.tool ? 3 : page.guide || page.guides ? 2 : 1);
      if (page.tool) expect(page.tool.faq.length).toBeGreaterThanOrEqual(5);
      expect(sitemap(base)).toContain(`${base}${page.path}`);
    }
    expect(all).toHaveLength(2 * (1 + toolOrder.length + 1 + guideOrder.length + 2));
  });
  it('only advertises the existing embedded tools', () => {
    const expected = [...toolOrder];
    expect(expected).toEqual(expect.arrayContaining(['organize', 'sign', 'merge', 'compress', 'split', 'redact', 'idcopy', 'images', 'ocr', 'batch', 'heic', 'translate']));
    for (const lang of ['pt', 'en']) {
      expect(all.filter(p => p.lang === lang && p.tool).map(p => p.tool!.id)).toEqual(expected);
      expect(all.filter(p => p.lang === lang && p.home)).toHaveLength(1);
    }
  });
  it('publishes translated batch pages with reciprocal links and app entry points', () => {
    const pt = all.find(page => page.lang === 'pt' && page.tool?.id === 'batch')!;
    const en = all.find(page => page.lang === 'en' && page.tool?.id === 'batch')!;
    expect(pt.path).toBe('/processar-pdf-em-lote/');
    expect(en.path).toBe('/en/batch-pdf/');
    expect(pt.alternate).toBe(en.path);
    expect(en.alternate).toBe(pt.path);
    for (const page of [pt, en]) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      expect(sitemap(base)).toContain(`${base}${page.path}`);
      expect(html).toContain(`https://app.example/?tool=batch&amp;lang=${page.lang}`);
      expect(html).toContain(`href="${page.alternate}"`);
    }
  });
  it('publishes translation pages and their app entry points', () => {
    const pt = all.find(p => p.lang === 'pt' && p.tool?.id === 'translate')!;
    const en = all.find(p => p.lang === 'en' && p.tool?.id === 'translate')!;
    expect(pt.path).toBe('/traduzir-pdf/'); expect(en.path).toBe('/en/translate-pdf/');
    expect(pt.alternate).toBe(en.path); expect(en.alternate).toBe(pt.path);
    for (const page of [pt, en]) expect(renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css')).toContain(`https://app.example/?tool=translate&amp;lang=${page.lang}`);
  });
  it('maps alternate slugs in both directions', () => {
    for (const page of all) { const other = all.find(p => p.path === page.alternate); expect(other?.alternate).toBe(page.path); expect(other?.tool?.id).toBe(page.tool?.id); expect(other?.home).toBe(page.home); }
  });
  it('navigates to the app without embedding or ad slots', () => {
    for (const page of all.filter(p => p.tool)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      // Tools without an embed parameter open the app home; the others deep-link with the embed tool.
      expect(html).toContain(page.tool!.app ? `https://app.example/?tool=${page.tool!.app}&amp;lang=${page.lang}` : `https://app.example/?lang=${page.lang}`);
      expect(html).not.toMatch(/<iframe|data-ad=|postMessage/);
    }
  });
  it('renders a searchable catalog homepage in both languages', () => {
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      expect(html).toContain('<h1>');
      expect(html).toContain('id="tool-search"');
      expect(html).toMatch(/role="statu|aria-live/);
      expect(html.match(/class="tool-card"/g)).toHaveLength(toolRegistry(page.lang).length);
      expect(html).toContain(`https://app.example/?tool=organize&amp;lang=${page.lang}`);
      expect(html).not.toMatch(/<iframe|data-ad=|postMessage/);
      expect(html).toContain('<header>');
      expect(html).toMatch(/<div class="desktop-nav"><nav/);
      expect(html).toMatch(/<details class="site-menu"><summary/);
      expect(html).not.toMatch(/class="app-cta" data-tool-id=/);
      // Every card identifies the tool for the search filter and links to its tool page.
      expect(html).toContain('data-name="');
      expect(html).toContain('data-keywords="');
    }
  });
  it('suggests search terms that match at least one rendered card', () => {
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const cards = [...html.matchAll(/<li class="tool-card" data-name="(.*?)" data-detail="(.*?)" data-keywords="(.*?)">/g)].map(m => [...m.slice(1)].map(decode));
      expect(cards).toHaveLength(toolRegistry(page.lang).length);
      const suggestions = (decode(html.match(/ data-empty="(.*?)"/)![1]).split(/(?:pesquisar por|searching for)\s*/)[1] ?? '').replace(/\.$/, '').split(/ ou | or |, /).filter(Boolean);
      expect(suggestions.length).toBeGreaterThan(0);
      for (const suggestion of suggestions)
        expect(cards.some(card => matchesTool(suggestion, ...card))).toBe(true);
    }
  });
  it('finds the intended cards using either language and synonyms', () => {
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const cards = [...html.matchAll(/<li class="tool-card" data-name="(.*?)" data-detail="(.*?)" data-keywords="(.*?)">[\s\S]*?<a class="tool-link" data-tool-id=".*?" href="(.*?)"/g)]
        .map(m => ({ fields: m.slice(1, 4).map(decode), url: decode(m[4]) }));
      for (const [query, id] of [['assinar', 'sign'], ['signature', 'sign'], ['juntar', 'merge'], ['combine', 'merge'], ['separar', 'split'], ['reduce', 'compress']]) {
        expect(cards.filter(card => matchesTool(query, ...card.fields)).map(card => new URL(card.url).searchParams.get('tool'))).toContain(id);
      }
    }
  });
  it('renders every registered tool, FAQ schema and correctly spaced sections', () => {
    const ads = { enabled: true, publisher: 'ca-pub-1234567890123456', units: { A: '1', B: '2', C: '3' } };
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css', ads);
      const ids = [...html.matchAll(/data-tool-id="([^"]+)"/g)].map(m => m[1]);
      expect(ids).toEqual(expect.arrayContaining(toolRegistry(page.lang).map(t => t.action)));
      for (const id of ids) expect(parseEmbedParams(`?tool=${id}`).tool).toBe(id);
      const schemas = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
      const faq = schemas.find(s => s['@type'] === 'FAQPage');
      expect(faq.mainEntity.length).toBeGreaterThan(0);
      for (const q of faq.mainEntity) expect(html).toContain(q.name);
      const markers = ['id="hero"', 'id="search"', 'id="popular"', 'data-ad-slot="A"', 'id="tools"', 'data-ad-slot="B"', 'id="how"', 'id="privacy"', 'id="faq"', 'data-ad-slot="C"'];
      expect(markers.map(m => html.indexOf(m))).toEqual([...markers.map(m => html.indexOf(m))].sort((a,b) => a-b));
      expect(html.indexOf('data-ad-slot="A"')).toBeGreaterThan(html.indexOf('id="popular"'));
      expect(renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css')).not.toContain('data-ad-slot=');
    }
  });
  it('links the dedicated organize tool page from both homepages', () => {
    expect(all.find(p => p.lang === 'pt' && p.tool?.id === 'organize')!.path).toBe('/organizar-pdf/');
    expect(all.find(p => p.lang === 'en' && p.tool?.id === 'organize')!.path).toBe('/en/organize-pdf/');
    expect(sitemap(base)).toContain(`${base}/organizar-pdf/`);
  });

  it('keeps titles 30-60 characters and descriptions within range, all unique', () => {
    for (const lang of ['pt', 'en']) {
      const titles = new Set<string>(), descriptions = new Set<string>();
      for (const page of all.filter(p => p.lang === lang)) {
        const { title, description } = pageMeta(page);
        expect(titles.has(title), `duplicate title ${title}`).toBe(false); titles.add(title);
        expect(descriptions.has(description), `duplicate description ${page.path}`).toBe(false); descriptions.add(description);
        if (page.tool || page.guide) {
          expect(title.length, `${page.path} title "${title}"`).toBeGreaterThanOrEqual(page.tool ? 50 : 40);
          expect(title.length, `${page.path} title "${title}"`).toBeLessThanOrEqual(page.tool ? 60 : 65);
          expect(description.length, `${page.path} description`).toBeGreaterThanOrEqual(140);
          expect(description.length, `${page.path} description`).toBeLessThanOrEqual(160);
        } else if (page.home || page.guides) {
          expect(title.length).toBeGreaterThanOrEqual(30); expect(title.length).toBeLessThanOrEqual(60);
          expect(description.length).toBeGreaterThanOrEqual(120); expect(description.length).toBeLessThanOrEqual(160);
        }
      }
    }
  });
  it('enforces word counts, FAQ sizes and related links on tool pages and guides', () => {
    const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
    for (const page of all.filter(p => p.tool)) {
      const n = words(pageText(page));
      expect(n, `${page.path} words`).toBeGreaterThanOrEqual(450); expect(n, `${page.path} words`).toBeLessThanOrEqual(900);
      expect(page.tool!.faq.length).toBeGreaterThanOrEqual(5); expect(page.tool!.faq.length).toBeLessThanOrEqual(8);
      expect(page.tool!.related.length).toBeGreaterThanOrEqual(3); expect(page.tool!.related.length).toBeLessThanOrEqual(5);
      expect(page.tool!.related).not.toContain(page.tool!.id);
      expect(page.tool!.steps.length).toBeGreaterThanOrEqual(3);
    }
    for (const lang of ['pt', 'en']) {
      const guides = all.filter(p => p.lang === lang && p.guide);
      expect(guides.length).toBeGreaterThanOrEqual(6);
      for (const g of guides) { expect(words(pageText(g)), `${g.path} words`).toBeGreaterThanOrEqual(700); expect(g.guide!.tools.length).toBeGreaterThanOrEqual(3); }
    }
  });
  it('declares reciprocal hreflang pairs plus x-default pointing to the English page', () => {
    for (const page of all) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const links = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map(m => [m[1], m[2]]));
      expect(Object.keys(links).sort()).toEqual(['en', 'pt', 'x-default']);
      expect(links['x-default']).toBe(links.en);
      const self = `${base}${page.path}`;
      expect(links[page.lang]).toBe(self);
      const other = all.find(p => p.path === page.alternate)!;
      expect(other.lang).not.toBe(page.lang);
      expect(links[other.lang]).toBe(`${base}${other.path}`);
      expect(all.find(p => p.path === other.alternate)).toBe(page);
      const sm = sitemap(base);
      expect(sm).toContain(`<loc>${self}</loc><lastmod>${SITE_UPDATED}</lastmod><xhtml:link rel="alternate" hreflang="pt" href="${links.pt}"/><xhtml:link rel="alternate" hreflang="en" href="${links.en}"/><xhtml:link rel="alternate" hreflang="x-default" href="${links.en}"/>`);
    }
  });
  it('resolves every internal link to a generated page or a known static file', () => {
    const known = new Set(all.map(p => p.path));
    for (const page of all) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const main = html.slice(html.indexOf('<main>'), html.indexOf('</footer>'));
      for (const m of main.matchAll(/href="(\/[^"#]*)(#[^"]*)?"/g)) expect(known.has(m[1]), `${page.path} links to missing ${m[1]}`).toBe(true);
      for (const m of main.matchAll(/href="(?!https?:|\/|#)([^"]*)"/g)) throw new Error(`${page.path} has a relative link ${m[1]}`);
    }
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      for (const p of all.filter(x => x.lang === page.lang && (x.tool || x.guide || x.guides))) expect(html, `${page.path} must link ${p.path}`).toContain(`href="${p.path}"`);
    }
    for (const page of all.filter(p => p.tool)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const internal = new Set([...html.slice(html.indexOf('<article')).matchAll(/<li><a href="(\/[^"]+)">/g)].map(m => m[1]));
      expect(internal.size, `${page.path} internal links`).toBeGreaterThanOrEqual(3);
      for (const id of page.tool!.related) expect(all.some(p => p.lang === page.lang && p.tool?.id === id), `${page.path} related ${id}`).toBe(true);
    }
  });
  it('emits parseable JSON-LD, breadcrumbs and the expected schema types', () => {
    for (const page of all) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      const schemas = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
      const types = schemas.map(s => s['@type']);
      if (page.home) expect(types).toEqual(expect.arrayContaining(['WebSite', 'Organization', 'FAQPage']));
      if (page.tool) {
        expect(types).toEqual(['SoftwareApplication', 'FAQPage', 'BreadcrumbList']);
        const crumbs = schemas[2].itemListElement; expect(crumbs).toHaveLength(2); expect(crumbs[1].item).toBe(`${base}${page.path}`);
        expect(html).toContain('<nav class="breadcrumb"'); expect(html).toContain('aria-current="page"');
        expect(JSON.stringify(schemas)).not.toMatch(/aggregateRating|"review"/);
      }
      if (page.guide) {
        expect(types).toEqual(['Article', 'BreadcrumbList']);
        expect(schemas[0].author['@type']).toBe('Organization'); expect(schemas[0].datePublished).toBe(SITE_UPDATED);
        expect(schemas[1].itemListElement).toHaveLength(3);
      }
      if (page.guides) expect(types).toEqual(['CollectionPage', 'BreadcrumbList']);
    }
  });
  it('lists the social image, favicons, manifest and theme colour on every page', () => {
    for (const page of all) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      expect(html).toContain(`<meta name="twitter:image" content="${base}/og-${page.lang}.png">`);
      expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
      expect(html).toContain('<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">');
      expect(html).toMatch(/<link rel="manifest" href="\/site(\.en)?\.webmanifest">/);
      expect(html).toContain('<meta name="theme-color"');
      expect(html).toContain('<meta name="robots" content="index, follow');
    }
    for (const lang of ['pt', 'en']) {
      const png = readFileSync(`site/assets/og-${lang}.png`);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    }
    for (const f of ['site/assets/site.webmanifest', 'site/assets/site.en.webmanifest']) expect(JSON.parse(readFileSync(f, 'utf8')).icons.length).toBeGreaterThan(0);
  });
  it('serves a noindex 404 page that is not in the sitemap and keeps robots.txt sitemap-only', () => {
    const html = renderNotFound(base, '/a.js', '/a.css');
    expect(html).toContain('<meta name="robots" content="noindex, follow">');
    expect(html).toContain('lang="pt"'); expect(html).toContain('lang="en"');
    expect(html).toContain('href="/"'); expect(html).toContain('href="/en/"');
    expect(sitemap(base)).not.toContain('404');
    expect(guidesBase).toEqual({ pt: '/guias/', en: '/en/guides/' });
    expect(readFileSync('vite.site.config.ts', 'utf8')).toContain("`User-agent: *\\nAllow: /\\nSitemap: ${new URL('/sitemap.xml', site).href}\\n`");
  });
  it('links the guides from the footer and the homepage and keeps ids aligned across languages', () => {
    for (const page of all.filter(p => p.home)) {
      const html = renderPage(page, base, 'https://app.example', '/runtime.js', '/site.css');
      expect(html).toContain(`<a href="${guidesBase[page.lang]}">`); expect(html).toContain('id="guides"'); expect(html).toContain('id="pages"');
    }
    const ids = (lang: string) => all.filter(p => p.lang === lang && p.guide).map(p => p.guide!.id);
    expect(ids('pt')).toEqual(ids('en'));
  });
});
