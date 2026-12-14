import type { AdConfig } from './adConfig';
import { pt, en } from '../src/i18n/messages';
import { toolRegistry } from '../src/lib/toolRegistry';
import type { Block, GuideContent, Language, ToolPageContent } from './types';
import { guideContent, toolContent } from './content';
import { SITE_UPDATED, THEME_COLOR, siteStrings } from './strings';

export type { Language } from './types';
type HomeContent = { title: string; description: string; h1: string; tagline: string; cta: string; explore: string; toolsHeading: string; searchLabel: string; statusSome: string; noResults: string; cardCta: string; trustHeading: string; trust: { title: string; detail: string }[]; privacyHeading: string; privacyText: string; privacyLink: string };
export type Page = { lang: Language; path: string; alternate: string; tool?: ToolPageContent; guide?: GuideContent; guides?: true; legal?: 'privacy' | 'cookies'; home?: boolean };
const data = { pt: pt.site, en: en.site };
// Search terms are not displayed; include common alternatives in both languages.
const aliases: Record<string, string> = {
  organize: 'organizar rearrange reorder rodar rotate páginas pages',
  sign: 'assinar assinatura rubricar sign signature',
  merge: 'juntar unir combinar merge combine join',
  compress: 'comprimir reduzir otimizar compress reduce optimize',
  split: 'dividir separar extrair split separate extract',
  redact: 'ocultar censurar proteger redact hide protect',
  idcopy: 'identificação identificação pessoal documento identity id copy',
  images: 'imagem imagens converter conversão image images convert conversion',
  ocr: 'digitalizar reconhecer texto scan recognize text',
};
export const guidesBase = { pt: '/guias/', en: '/en/guides/' } as const;
export function pages(): Page[] {
  return (['pt', 'en'] as const).flatMap(lang => {
    const other: Language = lang === 'pt' ? 'en' : 'pt';
    const prefix = lang === 'pt' ? '/' : '/en/';
    const otherPrefix = other === 'pt' ? '/' : '/en/';
    const home: Page = { lang, home: true, path: prefix, alternate: otherPrefix };
    const tools = toolContent[lang].map((tool): Page => ({ lang, tool, path: `${prefix}${tool.slug}/`, alternate: `${otherPrefix}${toolContent[other].find(t => t.id === tool.id)!.slug}/` }));
    const guides: Page = { lang, guides: true, path: guidesBase[lang], alternate: guidesBase[other] };
    const articles = guideContent[lang].map((guide): Page => ({ lang, guide, path: `${guidesBase[lang]}${guide.slug}/`, alternate: `${guidesBase[other]}${guideContent[other].find(g => g.id === guide.id)!.slug}/` }));
    const legal = (['privacy', 'cookies'] as const).map((kind): Page => ({ lang, legal: kind, path: prefix + (kind === 'privacy' ? (lang === 'pt' ? 'privacidade' : 'privacy') : 'cookies') + '/', alternate: otherPrefix + (kind === 'privacy' ? (other === 'pt' ? 'privacidade' : 'privacy') : 'cookies') + '/' }));
    return [home, ...tools, guides, ...articles, ...legal];
  });
}
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const json = (v: unknown) => JSON.stringify(v).replaceAll('<', '\\u003c');
const url = (base: string, path: string) => new URL(path, base).href;
/** Deep link into the app: the embed tool parameter when the tool has one, otherwise the app home. */
export function appUrl(appOrigin: string, lang: Language, tool: string | null): string {
  return url(appOrigin, tool ? `/?tool=${encodeURIComponent(tool)}&lang=${lang}` : `/?lang=${lang}`);
}
const social = (lang: Language) => `/og-${lang}.png`;
const blocksHtml = (blocks: Block[]) => blocks.map(b => `<section><h2>${esc(b.h)}</h2>${(b.p ?? []).map(p => `<p>${esc(p)}</p>`).join('')}${b.ul ? `<ul>${b.ul.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}${b.ol ? `<ol>${b.ol.map(i => `<li>${esc(i)}</li>`).join('')}</ol>` : ''}</section>`).join('');
/** Plain text of a page body, used by tests to enforce minimum word counts. */
export function pageText(page: Page): string {
  const blockText = (b: Block) => [b.h, ...(b.p ?? []), ...(b.ul ?? []), ...(b.ol ?? [])].join(' ');
  if (page.tool) return [page.tool.intro, ...page.tool.steps, ...page.tool.sections.map(blockText), ...page.tool.faq.flat()].join(' ');
  if (page.guide) return [page.guide.intro, ...page.guide.sections.map(blockText)].join(' ');
  return '';
}
export function pageMeta(page: Page): { title: string; description: string } {
  const d = data[page.lang], l = d.labels, s = siteStrings[page.lang];
  if (page.home) return { title: s.homeTitle, description: s.homeDescription };
  if (page.tool) return { title: page.tool.title, description: page.tool.description };
  if (page.guide) return { title: page.guide.title, description: page.guide.description };
  if (page.guides) return { title: s.guidesTitle, description: s.guidesDescription };
  return { title: `${page.legal === 'privacy' ? l.privacy : l.cookies} | ${l.brand}`, description: page.legal === 'privacy' ? d.legal.privacyText[0] : d.legal.cookiesText[0] };
}
export function renderPage(page: Page, siteUrl: string, appOrigin: string, script: string, css: string, ads?: AdConfig, dev = false): string {
  const d = data[page.lang], l = d.labels, h = d.home, tool = page.tool, guide = page.guide, legal = page.legal, home = page.home === true;
  const s = siteStrings[page.lang];
  const { title, description } = pageMeta(page);
  const pageUrl = url(siteUrl, page.path);
  const homePath = page.lang === 'pt' ? '/' : '/en/';
  const toolPages = pages().filter(p => p.lang === page.lang && p.tool);
  const guidePages = pages().filter(p => p.lang === page.lang && p.guide);
  const toolLink = (id: string) => toolPages.find(p => p.tool!.id === id);
  const linkItem = (p: Page, text: string) => `<li><a href="${esc(p.path)}">${esc(text)}</a></li>`;
  const faqHtml = (items: string[][]) => items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
  const homeFaq = (page.lang === 'pt' ? pt : en).siteHome.faq;
  const faqSchema = (items: string[][]) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  const crumbs = (items: [string, string][]) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url(siteUrl, path) })) });
  const org = { '@type': 'Organization', name: s.orgName, url: url(siteUrl, homePath), logo: url(siteUrl, '/icon-512.png') };
  const guidesPath = guidesBase[page.lang];
  const trail: [string, string][] = tool ? [[s.home, homePath], [tool.name, page.path]] : guide ? [[s.home, homePath], [s.guides, guidesPath], [guide.h1, page.path]] : page.guides ? [[s.home, homePath], [s.guides, page.path]] : [];
  const articleDates = new Date(SITE_UPDATED + 'T00:00:00Z').toLocaleDateString(s.intlLocale, { dateStyle: 'long', timeZone: 'UTC' });
  const schema: unknown[] = home
    ? [{ '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: pageUrl, inLanguage: page.lang }, faqSchema(homeFaq), { '@context': 'https://schema.org', '@type': 'WebSite', name: s.orgName, url: pageUrl, inLanguage: page.lang, publisher: org }, { '@context': 'https://schema.org', ...org }]
    : tool ? [{ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: tool.name, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web', description, url: pageUrl, inLanguage: page.lang, isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' } }, faqSchema(tool.faq), crumbs(trail)]
    : guide ? [{ '@context': 'https://schema.org', '@type': 'Article', headline: guide.h1, description, inLanguage: page.lang, datePublished: SITE_UPDATED, dateModified: SITE_UPDATED, mainEntityOfPage: pageUrl, url: pageUrl, image: url(siteUrl, social(page.lang)), author: org, publisher: org }, crumbs(trail)]
    : page.guides ? [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description, url: pageUrl, inLanguage: page.lang, isPartOf: { '@type': 'WebSite', name: s.orgName, url: url(siteUrl, homePath) } }, crumbs(trail)]
    : [{ '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: pageUrl }];
  const registry = toolRegistry(page.lang), otherRegistry = toolRegistry(page.lang === 'pt' ? 'en' : 'pt');
  const copy = (page.lang === 'pt' ? pt : en);
  const card = (item: typeof registry[number], index: number) => {
    const other = otherRegistry[index];
    const keywords = [item.aliases, aliases[item.action] ?? '', other.name, other.detail, other.aliases, copy.catalog.categories[item.category]].join(' ');
    return `<li class="tool-card" data-name="${esc(item.name)}" data-detail="${esc(item.detail)}" data-keywords="${esc(keywords)}"><h3><a class="tool-link" data-tool-id="${esc(item.action)}" href="${esc(appUrl(appOrigin, page.lang, item.action))}">${esc(item.name)}</a></h3><p>${esc(item.detail)}</p></li>`;
  };
  const categories = copy.catalog.categories.map((name, category) => `<div class="category"><h3>${esc(name)}</h3><ul class="tool-grid">${registry.map((item, index) => item.category === category ? card(item, index) : '').join('')}</ul></div>`).join('');
  const popular = ['merge', 'compress', 'sign', 'split'].map(id => { const item = registry.find(t => t.action === id)!; return `<li><a class="app-cta app-cta-secondary" href="${esc(appUrl(appOrigin, page.lang, id))}">${esc(item.name)}</a></li>`; }).join('');
  const privacyHref = page.lang === 'pt' ? '/privacidade/' : '/en/privacy/';
  const AdSlot = (placement: 'A' | 'B' | 'C') => ads?.enabled && ads.units[placement] ? `<aside class="ad-slot" data-ad-slot="${placement}" data-unit="${esc(ads.units[placement])}" aria-label="${esc(l.advertisement)}"><span class="ad-label">${esc(l.advertisement)}</span>${dev ? `<span class="ad-placeholder">${esc(l.adPlaceholder)}</span>` : ''}</aside>` : '';
  const breadcrumb = trail.length ? `<nav class="breadcrumb" aria-label="${esc(s.breadcrumb)}"><ol>${trail.map(([name, path], i) => i === trail.length - 1 ? `<li><span aria-current="page">${esc(name)}</span></li>` : `<li><a href="${esc(path)}">${esc(name)}</a></li>`).join('')}</ol></nav>` : '';
  const allTools = `<section class="home-note" id="pages"><h2>${esc(s.allToolsHeading)}</h2><p>${esc(s.allToolsIntro)}</p><ul class="links page-links">${toolPages.map(p => linkItem(p, p.tool!.name)).join('')}</ul></section>`;
  const homeGuides = `<section class="home-note" id="guides"><h2>${esc(s.guidesHomeHeading)}</h2><p>${esc(s.guidesHomeIntro)}</p><ul class="links page-links">${guidePages.map(p => linkItem(p, p.guide!.h1)).join('')}</ul><p><a href="${esc(guidesBase[page.lang])}">${esc(s.guides)}</a></p></section>`;
  let body: string;
  if (home) body = `<section class="home-hero" id="hero"><h1>${esc(h.h1)}</h1><p class="hero-tagline">${esc(h.tagline)}</p><div class="hero-actions"><a class="app-cta" href="${esc(appUrl(appOrigin, page.lang, 'organize'))}">${esc(l.openApp)}</a></div><p>${esc(h.trust[0].title)}</p></section><section class="tool-catalog" id="search"><div class="tool-search"><label for="tool-search">${esc(h.searchLabel)}</label><input type="search" id="tool-search" data-some="${esc(h.statusSome)}" data-empty="${esc(h.noResults)}" autocomplete="off" spellcheck="false"></div><p class="tool-status" role="status" aria-live="polite"></p></section><section class="home-note" id="popular"><h2>${esc(copy.siteHome.popular)}</h2><ul class="popular-list">${popular}</ul></section>${AdSlot('A')}<section class="tool-catalog" id="tools"><h2>${esc(copy.siteHome.categories)}</h2>${categories}</section>${AdSlot('B')}<section class="home-note" id="how"><h2>${esc(l.how)}</h2><ol>${copy.siteHome.howSteps.map(step => `<li>${esc(step)}</li>`).join('')}</ol></section>${allTools}${homeGuides}<section class="home-note" id="privacy"><h2>${esc(h.privacyHeading)}</h2><p>${esc(copy.siteHome.privacy)}</p><p><a href="${esc(privacyHref)}">${esc(h.privacyLink)}</a></p></section><section class="home-note" id="faq"><h2>${esc(l.faq)}</h2>${faqHtml(homeFaq)}</section>${AdSlot('C')}`;
  else if (tool) {
    const related = tool.related.map(id => toolLink(id)).filter((p): p is Page => !!p);
    const relatedGuides = guidePages.filter(g => g.guide!.tools.includes(tool.id));
    body = `${breadcrumb}<article class="doc"><h1>${esc(tool.h1)}</h1><p class="intro">${esc(tool.intro)}</p><p><a class="app-cta" href="${esc(appUrl(appOrigin, page.lang, tool.app))}">${esc(tool.app ? s.openTool : s.openAppHome)}</a></p><section><h2>${esc(l.how)}</h2><ol>${tool.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol></section>${blocksHtml(tool.sections)}<section><h2>${esc(l.faq)}</h2>${faqHtml(tool.faq)}</section><section><h2>${esc(s.relatedTools)}</h2><ul class="links">${related.map(p => linkItem(p, p.tool!.name)).join('')}</ul></section>${relatedGuides.length ? `<section><h2>${esc(s.relatedGuides)}</h2><ul class="links">${relatedGuides.map(p => linkItem(p, p.guide!.h1)).join('')}</ul></section>` : ''}</article>`;
  } else if (guide) {
    const used = guide.tools.map(id => toolLink(id)).filter((p): p is Page => !!p);
    const more = guidePages.filter(p => p.guide!.id !== guide.id);
    body = `${breadcrumb}<article class="doc"><h1>${esc(guide.h1)}</h1><p class="meta">${esc(s.updated)} <time datetime="${SITE_UPDATED}">${esc(articleDates)}</time></p><p class="intro">${esc(guide.intro)}</p>${blocksHtml(guide.sections)}<section><h2>${esc(s.guideTools)}</h2><ul class="links">${used.map(p => linkItem(p, p.tool!.name)).join('')}</ul></section><section><h2>${esc(s.moreGuides)}</h2><ul class="links">${more.map(p => linkItem(p, p.guide!.h1)).join('')}</ul></section></article>`;
  } else if (page.guides) body = `${breadcrumb}<article class="doc"><h1>${esc(s.guidesH1)}</h1><p class="intro">${esc(s.guidesIntro)}</p><ul class="guide-list">${guidePages.map(p => `<li><h2><a href="${esc(p.path)}">${esc(p.guide!.h1)}</a></h2><p>${esc(p.guide!.description)}</p></li>`).join('')}</ul></article>`;
  else body = `<h1>${esc(legal === 'privacy' ? l.privacy : l.cookies)}</h1><section>${(legal === 'privacy' ? d.legal.privacyText : d.legal.cookiesText).map(x => `<p>${esc(x)}</p>`).join('')}</section>`;
  const ptUrl = url(siteUrl, page.lang === 'pt' ? page.path : page.alternate), enUrl = url(siteUrl, page.lang === 'en' ? page.path : page.alternate);
  const navigation = `<nav aria-label="${esc(copy.siteHome.menu)}"><a href="${homePath}#tools">${esc(h.toolsHeading)}</a><a href="${homePath}#privacy">${esc(copy.siteHome.privacyNav)}</a><a href="${esc(page.alternate)}" hreflang="${page.lang === 'pt' ? 'en' : 'pt'}">${esc(l.language)}</a><label>${esc(l.theme)} <select class="theme-select" aria-label="${esc(l.theme)}"><option value="system">${esc(l.themeSystem)}</option><option value="light">${esc(l.themeLight)}</option><option value="dark">${esc(l.themeDark)}</option></select></label></nav>`;
  const header = `<a class="brand" href="${homePath}">${esc(l.brand)}</a><div class="desktop-nav">${navigation}</div><details class="site-menu"><summary>${esc(copy.siteHome.menu)}</summary>${navigation}</details>`;
  const image = url(siteUrl, social(page.lang));
  const og = [
    ['og:type', guide ? 'article' : 'website'], ['og:site_name', s.orgName], ['og:title', title], ['og:description', description], ['og:url', pageUrl], ['og:image', image], ['og:image:type', 'image/png'], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', s.ogAlt], ['og:locale', s.locale], ['og:locale:alternate', s.localeAlt],
    ...(guide ? [['article:published_time', SITE_UPDATED], ['article:modified_time', SITE_UPDATED]] : []),
  ].map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('');
  const twitter = [['twitter:card', 'summary_large_image'], ['twitter:title', title], ['twitter:description', description], ['twitter:image', image], ['twitter:image:alt', s.ogAlt]].map(([k, v]) => `<meta name="twitter:${k.slice(8)}" content="${esc(v)}">`).join('');
  return `<!doctype html><html lang="${page.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect x='5' y='2' width='22' height='28' rx='3' fill='%232b59c3'/></svg>"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="${s.webManifest}"><meta name="theme-color" content="${THEME_COLOR.light}" media="(prefers-color-scheme: light)"><meta name="theme-color" content="${THEME_COLOR.dark}" media="(prefers-color-scheme: dark)"><title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="robots" content="index, follow, max-image-preview:large"><link rel="canonical" href="${esc(pageUrl)}"><link rel="alternate" hreflang="pt" href="${esc(ptUrl)}"><link rel="alternate" hreflang="en" href="${esc(enUrl)}"><link rel="alternate" hreflang="x-default" href="${esc(enUrl)}">${og}${twitter}${schema.map(x => `<script type="application/ld+json">${json(x)}</script>`).join('')}<script src="/theme-init.js"></script><link rel="stylesheet" href="${esc(css)}"><script type="module" src="${esc(script)}"></script></head><body data-lang="${page.lang}"${home && ads?.enabled ? ` data-ad-publisher="${esc(ads.publisher)}"` : ''}><header>${header}</header><main>${body}</main><footer>${home && ads?.enabled ? `<button type="button" id="manage-consent">${esc(l.manageCookies)}</button>` : ''}<a href="${homePath}">${esc(l.home)}</a><a href="${guidesPath}">${esc(s.guides)}</a><a href="${page.lang === 'pt' ? '/privacidade/' : '/en/privacy/'}">${esc(l.privacy)}</a><a href="${page.lang === 'pt' ? '/cookies/' : '/en/cookies/'}">${esc(l.cookies)}</a><a href="${esc(page.alternate)}">${esc(l.language)}</a></footer></body></html>`;
}
/** Bilingual 404 page (served by the static host for any unknown path; noindex, not in the sitemap). */
export function renderNotFound(siteUrl: string, script: string, css: string): string {
  const block = (lang: Language) => { const s = siteStrings[lang]; return `<section lang="${lang}"><h1>${esc(s.notFoundTitle)}</h1><p>${esc(s.notFoundText)}</p><p><a class="app-cta" href="${lang === 'pt' ? '/' : '/en/'}">${esc(s.notFoundHome)}</a></p></section>`; };
  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/icon-192.png" type="image/png"><meta name="robots" content="noindex, follow"><title>${esc(siteStrings.pt.notFoundTitle)} | ${esc(siteStrings.en.notFoundTitle)}</title><meta name="description" content="${esc(siteStrings.pt.notFoundText)}"><script src="/theme-init.js"></script><link rel="stylesheet" href="${esc(css)}"><script type="module" src="${esc(script)}"></script></head><body data-lang="pt"><main class="not-found">${block('pt')}${block('en')}</main></body></html>`;
}
export function sitemap(siteUrl: string) {
  const all = pages();
  const entry = (p: Page) => {
    const pt = url(siteUrl, p.lang === 'pt' ? p.path : p.alternate), en = url(siteUrl, p.lang === 'en' ? p.path : p.alternate);
    return `<url><loc>${esc(url(siteUrl, p.path))}</loc><lastmod>${SITE_UPDATED}</lastmod><xhtml:link rel="alternate" hreflang="pt" href="${esc(pt)}"/><xhtml:link rel="alternate" hreflang="en" href="${esc(en)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${esc(en)}"/></url>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${all.map(entry).join('')}</urlset>`;
}
