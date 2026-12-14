import { decodePDFRawStream, PDFArray, PDFContentStream, PDFDocument, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import { anchorToPdf, DEFAULT_PAGE_NUMBERS, DEFAULT_WATERMARK, NUMBER_MARGIN, numberAnchor, pageNumberLabel, watermarkAnchor } from './decorations';
import { pdfToDisplay } from './geometry';
import { layoutStamp, stampLabel } from './marks';
import type { Doc, PageNumbers, Source, Sources } from './types';
import { patchPageNumbers, patchWatermark } from './workspace';

const pn = (o: Partial<PageNumbers> = {}): PageNumbers => ({ ...DEFAULT_PAGE_NUMBERS, ...o });

describe('pageNumberLabel', () => {
  it('formatos em português e inglês', () => {
    const f = (format: PageNumbers['format'], lang: 'pt' | 'en') => pageNumberLabel(2, 10, pn({ format }), lang);
    expect(f('n', 'pt')).toBe('3');
    expect(f('n-of-total', 'en')).toBe('3/10');
    expect(f('page-n', 'pt')).toBe('Página 3');
    expect(f('page-n', 'en')).toBe('Page 3');
    expect(f('page-n-of-total', 'pt')).toBe('Página 3 de 10');
    expect(f('page-n-of-total', 'en')).toBe('Page 3 of 10');
  });
  it('startAt desloca número e total', () => {
    expect(pageNumberLabel(0, 4, pn({ format: 'n-of-total', startAt: 5 }), 'pt')).toBe('5/8');
    expect(pageNumberLabel(3, 4, pn({ format: 'n-of-total', startAt: 5 }), 'pt')).toBe('8/8');
  });
  it('skipFirst deixa a primeira sem número mas conta-a', () => {
    const o = pn({ skipFirst: true });
    expect(pageNumberLabel(0, 3, o, 'pt')).toBeNull();
    expect(pageNumberLabel(1, 3, o, 'pt')).toBe('2');
  });
});

describe('âncoras', () => {
  const box: [number, number, number, number] = [0, 0, 600, 800];
  const dims = (rot: number): [number, number] => (rot % 180 ? [800, 600] : [600, 800]);
  const tw = 40, fs = 10;

  it('a numeração fica em baixo ao centro da página mostrada, para qualquer rotação', () => {
    for (const rot of [0, 90, 180, 270]) {
      const [W, H] = dims(rot);
      const a = numberAnchor('bottom-center', W, H, fs, tw);
      expect(a.x).toBeCloseTo((W - tw) / 2);
      expect(a.y).toBeCloseTo(H - NUMBER_MARGIN);
      const q = anchorToPdf(a, box, rot);
      expect(q.rotate).toBe(rot);
      // volta ao ecrã: tem de dar a mesma posição
      const [dx, dy] = pdfToDisplay(q.x, q.y, box, rot);
      expect(dx).toBeCloseTo(a.x);
      expect(dy).toBeCloseTo(a.y);
    }
  });

  it('coordenadas PDF concretas', () => {
    const a0 = anchorToPdf(numberAnchor('bottom-center', 600, 800, fs, tw), box, 0);
    expect(a0.x).toBeCloseTo(280); expect(a0.y).toBeCloseTo(NUMBER_MARGIN);
    // rodada 90°: o fundo visual é o lado direito da página sem rotação
    const a90 = anchorToPdf(numberAnchor('bottom-center', 800, 600, fs, tw), box, 90);
    expect(a90.x).toBeCloseTo(600 - NUMBER_MARGIN); expect(a90.y).toBeCloseTo(380);
    // 180°: o fundo visual é o topo
    const a180 = anchorToPdf(numberAnchor('bottom-center', 600, 800, fs, tw), box, 180);
    expect(a180.x).toBeCloseTo(320); expect(a180.y).toBeCloseTo(800 - NUMBER_MARGIN);
    // 270°: o fundo visual é o lado esquerdo
    const a270 = anchorToPdf(numberAnchor('bottom-center', 800, 600, fs, tw), box, 270);
    expect(a270.x).toBeCloseTo(NUMBER_MARGIN); expect(a270.y).toBeCloseTo(420);
  });

  it('cantos e margens', () => {
    expect(numberAnchor('top-left', 600, 800, fs, tw)).toMatchObject({ x: NUMBER_MARGIN });
    expect(numberAnchor('top-right', 600, 800, fs, tw).x).toBeCloseTo(600 - NUMBER_MARGIN - tw);
    expect(numberAnchor('top-center', 600, 800, fs, tw).y).toBeGreaterThan(NUMBER_MARGIN);
  });

  it('a marca d’água fica centrada na página mostrada, rodada com a página', () => {
    for (const rot of [0, 90, 180, 270]) {
      const [W, H] = dims(rot);
      const a = watermarkAnchor(W, H, 100, 300, 45);
      const q = anchorToPdf(a, box, rot);
      expect(q.rotate).toBe((45 + rot) % 360);
      // o centro do texto (meio da largura e das maiúsculas) coincide com o centro da página
      const r = (45 * Math.PI) / 180;
      const cx = a.x + Math.cos(r) * 150 + -Math.sin(r) * 36;
      const cy = a.y + -Math.sin(r) * 150 + -Math.cos(r) * 36;
      expect(cx).toBeCloseTo(W / 2);
      expect(cy).toBeCloseTo(H / 2);
    }
    // a 0 graus o texto começa à esquerda do centro
    const flat = watermarkAnchor(600, 800, 100, 300, 0);
    expect(flat.x).toBeCloseTo(150);
    expect(flat.y).toBeCloseTo(400 + 36);
  });
});

describe('carimbos (lógica pura)', () => {
  it('maiúsculas numa só linha e caixa proporcional ao texto', () => {
    expect(stampLabel('  pago \n em  dia ')).toBe('PAGO EM DIA');
    const l = layoutStamp('pagamento', 20, (s) => s.length * 14);
    expect(l.w).toBeCloseTo(9 * 14 + 2 * 17);
    expect(l.h).toBe(40);
  });
});

describe('patches do documento', () => {
  const doc: Doc = { pages: [], placements: [] };
  it('criam com valores por omissão e não mudam se nada muda', () => {
    const a = patchPageNumbers(doc, { enabled: true });
    expect(a.decorations?.pageNumbers).toMatchObject({ enabled: true, position: 'bottom-center', startAt: 1 });
    expect(patchPageNumbers(a, { enabled: true })).toBe(a);
    const b = patchWatermark(a, { text: 'CÓPIA', enabled: true });
    expect(b.decorations?.watermark).toMatchObject({ text: 'CÓPIA', angle: 45 });
    expect(b.decorations?.pageNumbers).toBe(a.decorations?.pageNumbers);
  });
});

async function pdfSource(n: number, rotate = 0): Promise<Source> {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([600, 800]);
  return { id: 's', name: 's.pdf', bytes: await d.save(), pdf: null, color: '', pages: Array(n).fill({ view: [0, 0, 600, 800], rotate }) };
}

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

/** Conteúdo (descodificado) da página: junta os fluxos de conteúdo referenciados por ela. */
function contents(page: PDFPage): string {
  const ctx = page.doc.context;
  const c = ctx.lookup(page.node.get(PDFName.of('Contents')));
  const list = (c instanceof PDFArray ? c.asArray().map((r) => ctx.lookup(r)) : [c]).filter(Boolean);
  return list.map((st) => latin1(st instanceof PDFRawStream ? decodePDFRawStream(st).decode() : (st as PDFContentStream).getUnencodedContents())).join('\n');
}

describe('buildPdf com numeração e marca d’água', () => {
  const hex = (s: string) => [...s].map((ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('');

  it('desenha numeração e marca d’água em cada página exportada (modo normal)', async () => {
    const src = await pdfSource(3);
    const sources: Sources = new Map([['s', src]]);
    const doc: Doc = {
      placements: [],
      pages: [0, 1, 2].map((i) => ({ id: 'p' + i, src: 's', index: i, rot: i === 1 ? 90 : 0 })),
      decorations: {
        pageNumbers: { ...DEFAULT_PAGE_NUMBERS, format: 'page-n-of-total' },
        watermark: { ...DEFAULT_WATERMARK, text: 'COPIA', opacity: 0.3 },
      },
    };
    const bytes = await buildPdf(doc, null, sources, { mode: 'vector', sigs: [], lang: 'en' });
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(3);
    const c0 = contents(out.getPages()[0]);
    expect(c0).toContain(hex('Page 1 of 3'));
    expect(c0).toContain(hex('COPIA'));
    expect(c0).toMatch(/Tj/);
    expect(contents(out.getPages()[2])).toContain(hex('Page 3 of 3'));
    expect(out.getPages()[1].getRotation().angle).toBe(90);
    expect(c0).toMatch(/\/\S+ gs/); // opacidade da marca d'água (ExtGState)
  });

  it('numera as páginas exportadas (seleção) de 1 a k, em português', async () => {
    const sources: Sources = new Map([['s', await pdfSource(4)]]);
    const doc: Doc = {
      placements: [],
      pages: [0, 1, 2, 3].map((i) => ({ id: 'p' + i, src: 's', index: i, rot: 0 })),
      decorations: { pageNumbers: { ...DEFAULT_PAGE_NUMBERS, format: 'page-n', skipFirst: true } },
    };
    const out = await PDFDocument.load(await buildPdf(doc, ['p2', 'p3'], sources, { mode: 'vector', sigs: [] }));
    expect(contents(out.getPages()[0])).not.toContain(hex('P'));
    expect(contents(out.getPages()[1])).toContain(hex('P\xE1gina 2'));
  });

  it('marca d’água com Unicode decomposto (CÓPIA) não falha', async () => {
    const sources: Sources = new Map([['s', await pdfSource(1)]]);
    const doc: Doc = {
      placements: [], pages: [{ id: 'p0', src: 's', index: 0, rot: 0 }],
      decorations: { watermark: { ...DEFAULT_WATERMARK, text: 'CO\u0301PIA' } },
    };
    const out = await PDFDocument.load(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [] }));
    expect(contents(out.getPages()[0])).toContain(hex('C\xD3PIA'));
  });

  it('desativado ou sem texto não desenha nada', async () => {
    const sources: Sources = new Map([['s', await pdfSource(1)]]);
    const doc: Doc = {
      placements: [], pages: [{ id: 'p0', src: 's', index: 0, rot: 0 }],
      decorations: { pageNumbers: { ...DEFAULT_PAGE_NUMBERS, enabled: false }, watermark: { ...DEFAULT_WATERMARK, text: '  ' } },
    };
    const out = await PDFDocument.load(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [] }));
    expect(contents(out.getPages()[0])).not.toMatch(/Tj/);
  });
});
