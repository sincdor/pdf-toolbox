import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import { formatDate, isSignature, kindOf, layoutText, migrateStampDefault, sanitizeText, STAMP_PRESETS } from './marks';
import type { Doc, Placement, Source, Sources } from './types';
import { deletePages, removePlacements, repeatPlacement, rotatePages } from './workspace';

const base = { x: 100, y: 100, w: 60, h: 20, color: 'blue', pressure: 50, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0 } as const;
const sig: Placement = { id: 's', pageId: 'p1', sigId: 'g', ...base };
const txt: Placement = { id: 't', pageId: 'p1', kind: 'text', sigId: '', text: 'Olá', style: 'typed', fontSize: 12, ...base };
const chk: Placement = { id: 'c', pageId: 'p1', kind: 'check', sigId: '', ...base, w: 16, h: 16 };

const sources: Sources = new Map([
  ['s', { id: 's', name: 'a.pdf', bytes: new Uint8Array(), pdf: null, color: '', pages: Array(3).fill({ view: [0, 0, 600, 800], rotate: 0 }) } as Source],
]);
const pages = [1, 2, 3].map((i) => ({ id: 'p' + i, src: 's', index: i - 1, rot: 0 }));

describe('formatDate', () => {
  const d = new Date(2026, 10, 4);
  it('formata por extenso e numérico', () => {
    expect(formatDate(d, 'pt', 'long')).toBe('4 de novembro de 2026');
    expect(formatDate(d, 'en', 'long')).toBe('4 November 2026');
    expect(formatDate(d, 'pt', 'short')).toBe('04/11/2026');
    expect(formatDate(d, 'en', 'short')).toBe('04/11/2026');
  });
  it('junta o local', () => {
    expect(formatDate(d, 'pt', 'long', ' Lisboa ')).toBe('Lisboa, 4 de novembro de 2026');
    expect(formatDate(d, 'en', 'short', 'Porto')).toBe('Porto, 04/11/2026');
  });
});

describe('mudança de idioma', () => {
  it('só o predefinido do carimbo acompanha o idioma; o texto do utilizador mantém-se', () => {
    expect(STAMP_PRESETS.pt[0]).toBe('PAGO');
    expect(migrateStampDefault('PAGO', 'pt', 'en')).toBe('PAID');
    expect(migrateStampDefault('PAID', 'en', 'pt')).toBe('PAGO');
    // mesma língua: nada muda
    expect(migrateStampDefault('PAGO', 'pt', 'pt')).toBe('PAGO');
    // predefinido antigo, escolhido pelo utilizador ou vazio: mantêm-se
    expect(migrateStampDefault('RECEBIDO', 'pt', 'en')).toBe('RECEBIDO');
    expect(migrateStampDefault('APROVADO', 'pt', 'en')).toBe('APROVADO');
    expect(migrateStampDefault('rascunho', 'pt', 'en')).toBe('rascunho');
    expect(migrateStampDefault('', 'en', 'pt')).toBe('');
  });
  it('a caixa de uma marca depende só do texto e da medida, nunca do idioma', () => {
    // com a mesma entrada e a mesma função de medida, o layout é determinístico;
    // o idioma só entra como o texto novo marcadamente depois de mudar de idioma
    const measure = (s: string) => s.length * 6;
    const l = layoutText('4 de novembro de 2026', 12, measure);
    expect(layoutText('4 de novembro de 2026', 12, measure)).toEqual(l);
    // texto e caixa evoluem juntos: outra data no outro idioma é outra caixa
    expect(layoutText('4 November 2026', 12, measure).w).not.toBe(l.w);
    expect(layoutText('4 de novembro de 2026', 12, measure).h).toBe(l.h);
  });
});

describe('kinds', () => {
  it('sem kind é assinatura', () => {
    expect(kindOf(sig)).toBe('signature');
    expect(isSignature(sig)).toBe(true);
    expect(isSignature(txt)).toBe(false);
  });
  it('layout e sanitização de texto', () => {
    const l = layoutText('ab\ncde', 10, (s) => s.length * 5);
    expect(l.lines).toEqual(['ab', 'cde']);
    expect(l.h).toBeCloseTo(2 * 12 + 3);
    expect(sanitizeText('a€😀\tb', new Set([97, 98, 32, 0x20ac]))).toBe('a€? b');
  });
});

describe('operações com vários tipos', () => {
  const doc: Doc = { pages, placements: [sig, txt, chk] };
  it('rodar a página mantém todas as marcas', () => {
    const d = rotatePages(doc, new Set(['p1']), 90, sources);
    expect(d.placements.map((p) => p.rot)).toEqual([90, 90, 90]);
    expect(d.placements.map((p) => p.kind)).toEqual([undefined, 'text', 'check']);
  });
  it('apagar a página remove-as', () => {
    expect(deletePages(doc, new Set(['p1'])).placements).toHaveLength(0);
  });
  it('repetir funciona por tipo e não repete', () => {
    const d = repeatPlacement(doc, 't', sources);
    expect(d.placements.filter((p) => p.kind === 'text')).toHaveLength(3);
    expect(d.placements.filter((p) => isSignature(p))).toHaveLength(1);
    expect(repeatPlacement(d, 't', sources)).toBe(d);
    expect(repeatPlacement(doc, 'c', sources).placements.filter((p) => p.kind === 'check')).toHaveLength(3);
    expect(removePlacements(d, (p) => p.kind === 'text').placements).toHaveLength(2);
  });
});

describe('buildPdf com texto impresso', () => {
  it('gera um PDF válido, também em páginas rodadas e com caracteres não codificáveis', async () => {
    const d = await PDFDocument.create();
    d.addPage([600, 800]);
    const src: Source = { id: 's', name: 's.pdf', bytes: await d.save(), pdf: null, color: '', pages: [{ view: [0, 0, 600, 800], rotate: 0 }] };
    const doc: Doc = {
      pages: [{ id: 'a', src: 's', index: 0, rot: 0 }, { id: 'b', src: 's', index: 0, rot: 90 }],
      placements: [
        { ...txt, id: '1', pageId: 'a', text: 'Lisboa, 4 de novembro de 2026\nção €' },
        { ...txt, id: '2', pageId: 'b', text: 'Olá', rot: 90, tilt: 3 },
      ],
    };
    const bytes = await buildPdf(doc, null, new Map([['s', src]]), { mode: 'vector', sigs: [] });
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(2);
    expect(out.getPage(0).node.Resources()?.toString()).toContain('Helvetica');
  });
});

describe('isEncodable', () => {
  const winAnsi = new Set([...'Olá ção,.-1234'].map((c) => c.codePointAt(0)!));
  it('decide se o texto cabe na fonte', async () => {
    const { isEncodable } = await import('./marks');
    expect(isEncodable('Olá ção\n1234', winAnsi)).toBe(true);
    expect(isEncodable('Łukasz', winAnsi)).toBe(false);
    expect(isEncodable('≥', winAnsi)).toBe(false);
    expect(isEncodable('', winAnsi)).toBe(true);
  });
});
