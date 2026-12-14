import { rotateCrop } from './pageLayout';
import { DEFAULT_PAGE_NUMBERS, DEFAULT_WATERMARK } from './decorations';
import { isBox, isRedact, isSignature, isText, kindOf } from './marks';
import { norm, pageGeom, rotatePlacement } from './geometry';
import type { Doc, FormValue, PageNumbers, PageRef, Placement, Sources, Watermark } from './types';
import type { OutlineNode } from './outlineTree';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const newSeed = () => (Math.random() * 1e9) | 0;
export const newJitter = () => (Math.random() - 0.5) * 2.4;
export const emptyDoc: Doc = { pages: [], placements: [], formValues: {} };

export function insertPages(doc: Doc, refs: PageRef[], index = doc.pages.length): Doc {
  const pages = doc.pages.slice();
  pages.splice(Math.max(0, Math.min(index, pages.length)), 0, ...refs);
  return { ...doc, pages };
}

/** Move as páginas `ids` (mantendo a ordem relativa) para a posição `toIndex` da lista original. */
export function movePages(doc: Doc, ids: Set<string>, toIndex: number): Doc {
  const moving = doc.pages.filter((p) => ids.has(p.id));
  if (!moving.length) return doc;
  let insertAt = 0;
  for (let i = 0; i < Math.min(toIndex, doc.pages.length); i++) if (!ids.has(doc.pages[i].id)) insertAt++;
  const rest = doc.pages.filter((p) => !ids.has(p.id));
  rest.splice(insertAt, 0, ...moving);
  if (rest.every((p, i) => p === doc.pages[i])) return doc;
  return { ...doc, pages: rest };
}

export function deletePages(doc: Doc, ids: Set<string>): Doc {
  if (!doc.pages.some((p) => ids.has(p.id))) return doc;
  return {
    ...doc,
    pages: doc.pages.filter((p) => !ids.has(p.id)),
    placements: doc.placements.filter((p) => !ids.has(p.pageId)),
    contentEdits: doc.contentEdits?.filter(e => !ids.has(e.pageId)),
    newFields: doc.newFields?.map(f => ({ ...f, widgets: f.widgets.filter(w => !ids.has(w.pageId)) })).filter(f => f.widgets.length > 0),
    // Edited bookmarks must keep pointing at existing pages (saved sessions and backups are validated against them).
    ...(doc.outline ? { outline: pruneOutline(doc.outline, ids) } : {}),
  };
}

/** Removes bookmarks of deleted pages; their children move up, as on export. */
function pruneOutline(nodes: OutlineNode[], removed: Set<string>): OutlineNode[] {
  return nodes.flatMap(n => { const children = pruneOutline(n.children, removed); return removed.has(n.pageId) ? children : [{ ...n, children }]; });
}

export function duplicatePages(doc: Doc, ids: Set<string>): Doc {
  const pages: PageRef[] = [];
  const placements = doc.placements.slice();
  const contentEdits = doc.contentEdits?.slice();
  for (const p of doc.pages) {
    pages.push(p);
    if (!ids.has(p.id)) continue;
    const copy = { ...p, id: uid() };
    pages.push(copy);
    for (const edit of doc.contentEdits ?? []) if (edit.pageId === p.id) contentEdits!.push({ ...edit, pageId: copy.id });
    for (const pl of doc.placements) {
      if (pl.pageId === p.id) placements.push({ ...pl, id: uid(), pageId: copy.id, seed: newSeed(), jitter: isBox(pl) ? 0 : newJitter() });
    }
  }
  const newFields = doc.newFields?.slice();
  for (const p of doc.pages) {
    if (!ids.has(p.id)) continue;
    const copy = pages[pages.indexOf(p) + 1];
    for (const f of doc.newFields ?? []) {
      const widgets = f.widgets.filter(w => w.pageId === p.id).map(w => ({ ...w, pageId: copy.id }));
      if (widgets.length) {
        let name = f.name + "_copy";
        while (newFields!.some(x => x.name === name)) name += "_copy";
        newFields!.push({ ...f, name, widgets });
      }
    }
  }
  return { ...doc, pages, placements, newFields, contentEdits };
}

export function rotatePages(doc: Doc, ids: Set<string>, delta: number, sources: Sources): Doc {
  const d = norm(delta);
  if (!d) return doc;
  const dims = new Map<string, [number, number]>();
  const pages = doc.pages.map((p) => {
    if (!ids.has(p.id)) return p;
    const g = pageGeom(p, sources);
    dims.set(p.id, [g.width, g.height]);
    return { ...p, rot: norm(p.rot + d), crop: p.crop ? rotateCrop(p.crop, g.width, g.height, d) : undefined };
  });
  const placements = doc.placements.map((pl) => {
    const wh = dims.get(pl.pageId);
    return wh ? rotatePlacement(pl, wh[0], wh[1], d) : pl;
  });
  const newFields = doc.newFields?.map(f => ({ ...f, widgets: f.widgets.map(w => { const wh = dims.get(w.pageId); return wh ? { ...w, ...rotateCrop(w, wh[0], wh[1], d) } : w; }) }));
  return { ...doc, pages, placements, newFields };
}

export function insertBlank(doc: Doc, index: number, w: number, h: number): Doc {
  return insertPages(doc, [{ id: uid(), src: null, w, h, rot: 0 }], index);
}

/** Inverte a ordem das páginas selecionadas (nas posições que ocupam) ou do documento inteiro. */
export function reversePages(doc: Doc, ids?: Set<string>): Doc {
  if (!ids || ids.size < 2) return { ...doc, pages: doc.pages.slice().reverse() };
  const pages = doc.pages.slice();
  const pos = pages.map((p, i) => (ids.has(p.id) ? i : -1)).filter((i) => i >= 0);
  const sel = pos.map((i) => pages[i]).reverse();
  pos.forEach((i, k) => { pages[i] = sel[k]; });
  return { ...doc, pages };
}

/**
 * Intercala frentes e versos: a primeira metade são as frentes, a segunda os versos
 * (normalmente digitalizados de trás para a frente, daí `reverseSecond`).
 */
export function interleave(doc: Doc, reverseSecond: boolean): Doc {
  const half = Math.ceil(doc.pages.length / 2);
  const a = doc.pages.slice(0, half);
  const b = doc.pages.slice(half);
  if (reverseSecond) b.reverse();
  const pages: PageRef[] = [];
  for (let i = 0; i < half; i++) {
    pages.push(a[i]);
    if (b[i]) pages.push(b[i]);
  }
  return { ...doc, pages };
}

/** Acrescenta à lista de origens sensíveis as que têm ocultações nas marcas indicadas (nunca retira). */
function withSensitive(doc: Doc, added: Placement[]): Doc {
  const srcs = new Set(doc.sensitiveSources ?? []);
  const before = srcs.size;
  for (const p of added) {
    if (!isRedact(p)) continue;
    const page = doc.pages.find((x) => x.id === p.pageId);
    if (page && page.src !== null) srcs.add(page.src);
  }
  return srcs.size === before ? doc : { ...doc, sensitiveSources: [...srcs] };
}

export function addPlacement(doc: Doc, p: Placement): Doc {
  return withSensitive({ ...doc, placements: [...doc.placements, p] }, [p]);
}

export function updatePlacement(doc: Doc, id: string, patch: Partial<Placement>): Doc {
  return { ...doc, placements: doc.placements.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function removePlacements(doc: Doc, pred: (p: Placement) => boolean): Doc {
  const placements = doc.placements.filter((p) => !pred(p));
  return placements.length === doc.placements.length ? doc : { ...doc, placements };
}

/**
 * Repete uma assinatura (rubrica) em todas as outras páginas, na mesma posição relativa,
 * cada uma com uma variação natural própria. Páginas que já têm essa assinatura são ignoradas.
 */
export function repeatPlacement(doc: Doc, id: string, sources: Sources): Doc {
  const src = doc.placements.find((p) => p.id === id);
  if (!src) return doc;
  const srcPage = doc.pages.find((p) => p.id === src.pageId);
  if (!srcPage) return doc;
  const g0 = pageGeom(srcPage, sources);
  const fx = (src.x + src.w / 2) / g0.width;
  const fy = (src.y + src.h / 2) / g0.height;
  // assinaturas, textos e carimbos têm identidade própria; as restantes marcas (caixas, ✓, ✗) comparam-se pela geometria
  const hasIdentity = isSignature(src) || isText(src) || kindOf(src) === 'stamp';
  const same = (p: Placement) =>
    kindOf(p) === kindOf(src) && (isSignature(src) ? p.sigId === src.sigId
      : isText(src) ? p.text === src.text && p.style === src.style
      : p.stampText === src.stampText && p.stampColor === src.stampColor);
  const has = new Set(hasIdentity ? doc.placements.filter(same).map((p) => p.pageId) : []);
  const added: Placement[] = [];
  for (const page of doc.pages) {
    if (has.has(page.id)) continue;
    const g = pageGeom(page, sources);
    const x = fx * g.width - src.w / 2, y = fy * g.height - src.h / 2;
    if (!hasIdentity && doc.placements.some((p) => p.pageId === page.id && kindOf(p) === kindOf(src)
      && Math.abs(p.x - x) < 1 && Math.abs(p.y - y) < 1 && Math.abs(p.w - src.w) < 1 && Math.abs(p.h - src.h) < 1)) continue;
    added.push({ ...src, id: uid(), pageId: page.id, rot: 0, seed: newSeed(), jitter: isBox(src) ? 0 : newJitter(), x, y });
  }
  return added.length ? withSensitive({ ...doc, placements: [...doc.placements, ...added] }, added) : doc;
}

/** Define o valor de um campo de formulário de uma origem. */
export function setFormValue(doc: Doc, srcId: string, name: string, value: FormValue): Doc {
  const cur = doc.formValues?.[srcId];
  if (cur && cur[name] === value) return doc;
  return { ...doc, formValues: { ...doc.formValues, [srcId]: { ...cur, [name]: value } } };
}

/** Substitui todos os valores de formulário (ex.: limpar). */
export function setFormValues(doc: Doc, values: NonNullable<Doc['formValues']>): Doc {
  return { ...doc, formValues: values };
}

/** Altera (ou cria, com os valores por omissão) a numeração de páginas. Sem alterações devolve o mesmo documento. */
export function patchPageNumbers(doc: Doc, patch: Partial<PageNumbers>): Doc {
  const cur = doc.decorations?.pageNumbers ?? { ...DEFAULT_PAGE_NUMBERS, enabled: false };
  const next = { ...cur, ...patch };
  if (doc.decorations?.pageNumbers && (Object.keys(next) as (keyof PageNumbers)[]).every((k) => next[k] === cur[k])) return doc;
  return { ...doc, decorations: { ...doc.decorations, pageNumbers: next } };
}

/** Altera (ou cria, com os valores por omissão) a marca d'água. */
export function patchWatermark(doc: Doc, patch: Partial<Watermark>): Doc {
  const cur = doc.decorations?.watermark ?? { ...DEFAULT_WATERMARK, enabled: false };
  const next = { ...cur, ...patch };
  if (doc.decorations?.watermark && (Object.keys(next) as (keyof Watermark)[]).every((k) => next[k] === cur[k])) return doc;
  return { ...doc, decorations: { ...doc.decorations, watermark: next } };
}
