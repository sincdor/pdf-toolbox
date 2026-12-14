import { PDFDict, PDFName, type PDFDocument } from 'pdf-lib';
import { isRedact } from './marks';
import type { Doc, PageRef, Sources } from './types';

/** Resolução (dpi) por omissão das páginas convertidas em imagem por terem zonas ocultadas. */
export const REDACT_DEFAULT_DPI = 200;
/**
 * JPEG a 0,92 em vez de PNG: uma página inteira em PNG é enorme quando é uma digitalização ou tem fotografias
 * (vários MB), enquanto o JPEG a 200 dpi mantém o texto legível e as caixas pretas nítidas, com tamanho previsível.
 */
export const REDACT_JPEG_QUALITY = 0.92;

export interface RasterImage { bytes: Uint8Array; format: 'jpg' | 'png' }
/** Devolve a imagem da página `index` (de `count`) com marcas e decorações já desenhadas. Injetável nos testes. */
/** `dpi` (opcional) substitui a resolução com que o rasterizador foi criado, só para esta página. */
export type PageRasterizer = (page: PageRef, index: number, count: number, dpi?: number) => Promise<RasterImage>;

/** Ids das páginas (entre `pages`) que têm pelo menos uma zona ocultada. */
export function redactedPageIds(doc: Pick<Doc, 'placements'>, pages: PageRef[]): Set<string> {
  const withRedact = new Set(doc.placements.filter(isRedact).map((p) => p.pageId));
  return new Set(pages.filter((p) => withRedact.has(p.id)).map((p) => p.id));
}

/** Origens que têm pelo menos uma página com zona ocultada em qualquer parte do documento. */
export function redactedSourceIds(doc: Pick<Doc, 'placements' | 'pages' | 'sensitiveSources'>): Set<string> {
  const withRedact = redactedPageIds(doc, doc.pages);
  const ids = new Set(doc.sensitiveSources ?? []);
  for (const p of doc.pages) if (p.src !== null && withRedact.has(p.id)) ids.add(p.src);
  return ids;
}

/** Há alguma ocultação (ou origem marcada como sensível): nomes de ficheiro e metadados devem ser neutros. */
export function hasRedaction(doc: Pick<Doc, 'placements' | 'sensitiveSources'>): boolean {
  return doc.placements.some(isRedact) || !!doc.sensitiveSources?.length;
}

/** Tamanho físico de uma página rasterizada: tamanho mostrado × /UserUnit. */
export function rasterPageSize(width: number, height: number, userUnit = 1): [number, number] {
  const u = userUnit > 0 ? userUnit : 1;
  return [width * u, height * u];
}

export function pageUserUnit(page: PageRef, sources: Sources): number {
  return (page.src !== null && sources.get(page.src)?.pages[page.index]?.userUnit) || 1;
}

/**
 * Páginas que saem como imagem: no modo digitalizado todas; no normal, TODAS as páginas de uma origem que tenha
 * alguma zona ocultada (mesmo as que não a têm, mesmo numa exportação parcial). Copiar uma página dessas origens
 * arrastaria, via ligações internas ou recursos partilhados, o conteúdo original da página ocultada.
 */
export function rasterPageIds(doc: Pick<Doc, 'placements' | 'pages' | 'sensitiveSources'>, pages: PageRef[], mode: 'vector' | 'scan'): Set<string> {
  if (mode === 'scan') return new Set(pages.map((p) => p.id));
  const srcs = redactedSourceIds(doc);
  const direct = redactedPageIds(doc, pages);
  return new Set(pages.filter((p) => direct.has(p.id) || (p.src !== null && srcs.has(p.src))).map((p) => p.id));
}

/** Pixels por ponto de visualização de um canvas renderizado (o pdf.js multiplica o tamanho pelo /UserUnit da página). */
export function overlayScale(canvasWidthPx: number, displayWidthPt: number): number {
  return displayWidthPt > 0 && canvasWidthPx > 0 ? canvasWidthPx / displayWidthPt : 1;
}

const IDENTIFYING_INFO = ['Title', 'Author', 'Subject', 'Keywords', 'Creator'];

/** Remove do PDF gerado os campos de metadados que podem revelar informação (título, autor, assunto, palavras-chave, criador). */
export function clearIdentifyingMetadata(out: PDFDocument) {
  const ref = out.context.trailerInfo.Info;
  const info = ref ? out.context.lookup(ref) : undefined;
  if (info instanceof PDFDict) for (const k of IDENTIFYING_INFO) info.delete(PDFName.of(k));
}

/** Inclui origens encriptadas, que pdf-lib não consegue copiar. */
export function exportRasterPageIds(doc: Pick<Doc, 'placements' | 'pages' | 'sensitiveSources'>, pages: PageRef[], sources: Sources): Set<string> {
  const ids = rasterPageIds(doc, pages, 'vector');
  const sensitive = redactedSourceIds(doc);
  const matches = new Map<string, boolean>();
  for (const page of pages) if (page.src !== null) {
    const source = sources.get(page.src);
    if (!matches.has(page.src)) matches.set(page.src, sensitive.has(page.src) || !!source && [...sensitive].some(id => { const bytes = sources.get(id)?.bytes; return !!bytes && (bytes === source.bytes || bytes.length === source.bytes.length && bytes.every((b, i) => b === source.bytes[i])); }));
    if (source?.encrypted || matches.get(page.src)) ids.add(page.id);
  }
  return ids;
}
