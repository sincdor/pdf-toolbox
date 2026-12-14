# SEO for the public site (u13)

Scope: the public site (`site/` multi-page build, `dist-site`). The app (`src/`) is a tool, not a search landing page.

## What was done

- **82 pages** (41 per language): home, 31 tool landing pages, guides index, 6 guides, privacy and cookies. Previously 30 pages (12 tools, thin copy).
- **Tool pages** (`site/content/tools-*.{pt,en}.ts`): 450-900 words each (the unit test enforces it), a title of 50-60 characters with the primary keyword first, a 140-160 character description, one H1, steps that quote the real UI labels, use cases, limits, a tool-specific privacy section, troubleshooting, 5-8 FAQs, 3-5 related tool links, related guides, breadcrumb navigation and `BreadcrumbList`, `SoftwareApplication` and `FAQPage` JSON-LD. No ratings or reviews are marked up.
- **Guides** (`site/content/guides.{pt,en}.ts`, URLs `/guias/` and `/en/guides/`): six how-to articles per language, 740+ words, `Article` JSON-LD (author and publisher are the organization) and links to the tools used. The home pages and every footer link to them.
- **Head**: canonical, `hreflang` pt / en / `x-default`, Open Graph (`og:image` 1200x630 from the site origin, size, alt, locale and alternate locale), Twitter `summary_large_image`, `theme-color` (light and dark), favicon (inline SVG plus 192 px PNG), `apple-touch-icon`, per-language `site(.en).webmanifest`, explicit `robots` meta. Home pages add `WebSite` and `Organization` JSON-LD.
- **sitemap.xml**: every page with `lastmod` and `xhtml:link` alternates (pt, en, x-default). `robots.txt` is unchanged apart from the sitemap URL.
- **404.html**: bilingual (PT and EN blocks), `noindex, follow`, links to both home pages, not in the sitemap. Cloudflare Pages serves it for unknown paths.
- **App origin is not indexable**: `<meta name="robots" content="noindex, nofollow">` in `index.html` and `X-Robots-Tag: noindex, nofollow` in `security/headers.ts` (`appHeaders`). The Quarkus mirror in `src/main/resources/application.properties` already has the same header; it was not touched. The site remains the only canonical entry point.
- **Performance**: no new render-blocking resources (only the existing blocking `theme-init.js` and the existing stylesheet), images are not used in page bodies so CLS stays 0, the ad slots of the home page are unchanged and still reserve their space. Pages are 12-25 kB of HTML.

### Decisions

- **x-default points to the English page** of each pair. x-default serves visitors whose language matches neither version, and for them English is the most widely understood fallback. Portuguese visitors are matched by `hreflang="pt"`, so the primary market is not affected.
- **One `lastmod` constant** (`SITE_UPDATED` in `site/strings.ts`) feeds the sitemap and the Article dates. Bump it when you change content, otherwise crawlers get a stale date.
- **Social images** are rendered once with `npm run build:og` (`site/og/generate.mjs`, local Chromium) and committed in `site/assets/`, so `build:site` needs no browser and makes no network request.
- **Deep links**: each tool page opens the app with `?tool=<embed tool>&lang=<lang>`. Tools without an embed parameter (form creator, bookmarks, signature verification, edit text) open the app home with `?lang=`.
- **Copy accuracy**: pages describe only what the app does today, including its limits (heuristic detection, signature check without certificate-chain validation, conservative text editing, protected PDFs exported as images). Edit existing text (F15) is documented as a conservative subset, since its browser acceptance is still pending in `docs/ROADMAP2-STATUS.md`.
- Tests: `src/lib/site.test.ts` covers unique titles and descriptions within length ranges, reciprocal hreflang, sitemap alternates and lastmod, internal link resolution, word counts, JSON-LD parsing and types, the 404, social images and manifests; `src/security.test.ts` covers the app noindex header and meta.

## Keyword map

Primary query first, then secondary queries. Pages exist in both languages with the slugs shown (EN pages live under `/en/`).

| Page (id) | PT slug | EN slug | PT queries | EN queries |
| --- | --- | --- | --- | --- |
| organize | organizar-pdf | organize-pdf | organizar pdf; reordenar páginas pdf, apagar páginas pdf | organize pdf; reorder pdf pages, delete pdf pages |
| sign | assinar-pdf | sign-pdf | assinar pdf online; assinar pdf grátis, assinatura em pdf | sign pdf online; add signature to pdf, free pdf signer |
| merge | juntar-pdf | merge-pdf | juntar pdf; unir pdf, combinar pdfs num só | merge pdf; combine pdf files, join pdfs |
| compress | comprimir-pdf | compress-pdf | comprimir pdf; reduzir tamanho pdf, pdf demasiado grande | compress pdf; reduce pdf size, shrink pdf for email |
| split | dividir-pdf | split-pdf | dividir pdf; extrair páginas pdf, separar pdf | split pdf; extract pages from pdf |
| redact | ocultar-dados-pdf | redact-pdf | ocultar dados pdf; censurar pdf, esconder informação num pdf | redact pdf; hide text in pdf, black out pdf |
| idcopy | copia-cartao-cidadao | id-card-copy | cópia cartão de cidadão pdf; fotocópia cartão cidadão online | id card copy pdf; copy of id document with watermark |
| images | pdf-para-imagem | pdf-to-image | pdf para imagem; pdf para jpg, pdf para png | pdf to image; pdf to jpg, pdf to png |
| ocr | ocr-pdf | ocr-pdf | ocr pdf; pdf pesquisável, reconhecer texto digitalização | ocr pdf; searchable pdf, scanned pdf to text |
| batch | processar-pdf-em-lote | batch-pdf | processar pdf em lote; comprimir vários pdfs | batch pdf processing; compress multiple pdfs |
| heic | heic-para-pdf | heic-to-pdf | heic para pdf; converter fotos iphone em pdf | heic to pdf; iphone photos to pdf |
| translate | traduzir-pdf | translate-pdf | traduzir pdf; traduzir documento pt en offline | translate pdf; translate pdf without uploading |
| jpg2pdf | jpg-para-pdf | jpg-to-pdf | jpg para pdf; imagem para pdf, fotos para pdf | jpg to pdf; image to pdf, photos to pdf |
| word | pdf-para-word | pdf-to-word | pdf para word; converter pdf em docx | pdf to word; pdf to docx |
| excel | pdf-para-excel | pdf-to-excel | pdf para excel; pdf para xlsx, extrair tabelas pdf | pdf to excel; pdf to csv, extract tables from pdf |
| protect | proteger-pdf | protect-pdf | proteger pdf com palavra-passe; encriptar pdf | password protect pdf; encrypt pdf |
| unlock | desbloquear-pdf | unlock-pdf | desbloquear pdf; remover palavra-passe pdf (com a palavra-passe) | unlock pdf; remove pdf password (known password) |
| rotate | rodar-pdf | rotate-pdf | rodar pdf; rodar páginas pdf | rotate pdf; rotate pdf pages |
| removepages | remover-paginas-pdf | remove-pdf-pages | remover páginas pdf; apagar páginas em branco | remove pages from pdf; delete blank pages |
| pagenumbers | numerar-paginas-pdf | add-page-numbers | numerar páginas pdf; número de página pdf | add page numbers to pdf; number pdf pages |
| watermark | marca-de-agua-pdf | watermark-pdf | marca de água pdf; carimbo confidencial pdf | watermark pdf; add text watermark |
| fillform | preencher-pdf | fill-pdf-form | preencher pdf; preencher formulário pdf | fill pdf form; fill out pdf online |
| compare | comparar-pdf | compare-pdf | comparar pdf; diferenças entre dois pdfs | compare pdf; pdf diff |
| extractimages | extrair-imagens-pdf | extract-images-from-pdf | extrair imagens de pdf; guardar imagens do pdf | extract images from pdf; save images from pdf |
| pdftotext | pdf-para-texto | pdf-to-text | pdf para texto; pdf para txt, pdf para markdown | pdf to text; pdf to txt, pdf to markdown |
| crop | recortar-pdf | crop-pdf | recortar pdf; cortar margens pdf | crop pdf; trim pdf margins |
| personaldata | detetar-dados-pessoais-pdf | detect-personal-data-pdf | detetar nif num pdf; ocultar iban e nif; dados pessoais pdf | find tax id in pdf; redact iban, personal data pdf |
| formcreator | criar-formulario-pdf | create-fillable-pdf-form | criar formulário pdf preenchível; campos de formulário pdf | create fillable pdf; add form fields to pdf |
| bookmarks | marcadores-pdf | pdf-bookmarks | marcadores pdf; índice de pdf | pdf bookmarks; pdf outline editor |
| verifysig | verificar-assinatura-pdf | verify-pdf-signature | verificar assinatura digital pdf | verify pdf digital signature |
| edittext | editar-texto-pdf | edit-pdf-text | editar texto em pdf; alterar texto de um pdf | edit pdf text; change text in pdf |

Guides (primary query is the guide title):

| Guide | PT slug | EN slug | Main long-tail queries |
| --- | --- | --- | --- |
| g-sign-phone | /guias/como-assinar-pdf-no-telemovel/ | /en/guides/how-to-sign-a-pdf-on-your-phone/ | como assinar pdf no telemóvel; sign pdf on phone |
| g-merge | /guias/como-juntar-pdfs-sem-instalar-nada/ | /en/guides/how-to-merge-pdfs-without-installing-anything/ | juntar pdfs sem instalar; merge pdfs without software |
| g-shrink | /guias/reduzir-tamanho-pdf-para-email/ | /en/guides/reduce-pdf-size-for-email/ | reduzir tamanho de pdf para email; pdf too large to email |
| g-hide-nif | /guias/ocultar-nif-num-pdf/ | /en/guides/hide-tax-id-and-iban-in-a-pdf/ | ocultar nif num pdf; hide tax id in pdf |
| g-idcopy | /guias/copia-cartao-cidadao-para-enviar/ | /en/guides/copy-id-card-to-send-online/ | cópia do cartão de cidadão para enviar; send id copy safely |
| g-heic | /guias/converter-fotos-iphone-heic-para-pdf/ | /en/guides/convert-iphone-heic-photos-to-pdf/ | converter fotos iphone heic para pdf; heic to pdf |

Possible pt-BR work: the site uses European Portuguese (`pt_PT`, informal "tu"). Brazilian searchers use different words (arquivo, celular, "grátis" is shared, "juntar PDF" is shared). Adding a pt-BR version later means a third language folder and `hreflang="pt-BR"`; do not point pt-BR users at `pt` with an incorrect locale tag in the meantime.

## Off-page checklist for the owner

Nothing below can be done from the repository.

1. **Domain and origins**: register the production domain; deploy site and app on distinct HTTPS origins (`VITE_SITE_URL` and `VITE_APP_ORIGIN` before `npm run build:site`); the canonical, hreflang, sitemap and social image URLs are generated from `VITE_SITE_URL`. Verify that `https://<site>/sitemap.xml` lists production URLs, not localhost.
2. **Redirects**: pick one host (apex or `www`) and 301 the other; force HTTPS; make sure the app host answers with `X-Robots-Tag: noindex, nofollow` (Cloudflare Pages reads `_headers` from the app build; the Quarkus mirror already sets it).
3. **Google Search Console**: add a Domain property (DNS TXT), submit `sitemap.xml`, inspect the home page and one tool page with URL inspection, check the Pages and hreflang reports a few days later.
4. **Bing Webmaster Tools**: import the site from Search Console, submit the sitemap (this also feeds DuckDuckGo and other Bing-based engines).
5. **Social previews**: paste a tool page URL into the Facebook sharing debugger, the LinkedIn post inspector and a messaging app; confirm the 1200x630 image appears. Re-run `npm run build:og` if you change the wording.
6. **Backlinks and directories**: submit the site to a few honest places (Product Hunt-style launch sites, privacy-focused tool lists, Portuguese tech blogs and communities, alternative-to lists). Avoid paid links and link exchanges. Write a short post about the Cartão de Cidadão copy and HEIC guides for Portuguese forums where those questions are common, always disclosing that you built the tool.
7. **Monitoring**: after two to four weeks look at queries and impressions per page in Search Console; compare with the keyword map above and adjust titles of pages with impressions but low click-through. Bump `SITE_UPDATED` when content changes.
8. **Google Business Profile**: not applicable (no physical business or local service area).
9. **Ads**: ad slots exist only on the home page; check the AdSense site approval separately, and keep `ads.txt` generated by the build.
10. **Cloudflare Pages**: confirm `404.html` is served with status 404 for an unknown URL and that `/_headers` is applied.
