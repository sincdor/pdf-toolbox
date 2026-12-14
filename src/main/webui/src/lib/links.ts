import { PDFArray, PDFDict, PDFName, PDFRef, PDFString, PDFHexString, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib';

/** Procura um destino nomeado em /Dests (catálogo) ou na árvore /Names /Dests. */
function namedDest(lib: PDFDocument, name: string): PDFObject | undefined {
  const cat = lib.catalog;
  const dests = cat.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const direct = dests?.get(PDFName.of(name));
  if (direct) return direct;
  const root = cat.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const seen = new Set<PDFDict>();
  const walk = (node: PDFDict | undefined): PDFObject | undefined => {
    if (!node || seen.has(node)) return undefined;
    seen.add(node);
    const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (names) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const k = names.lookup(i);
        const key = k instanceof PDFString || k instanceof PDFHexString ? k.decodeText() : k instanceof PDFName ? k.decodeText() : null;
        if (key === name) return names.get(i + 1);
      }
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    for (let i = 0; kids && i < kids.size(); i++) {
      const r = walk(kids.lookupMaybe(i, PDFDict));
      if (r) return r;
    }
    return undefined;
  };
  return walk(root);
}

/** Referência da página a que um destino (matriz, dicionário com /D ou nome) aponta; undefined se não for uma página local. */
function destTarget(lib: PDFDocument, dest: PDFObject | undefined, depth = 0): PDFRef | undefined {
  if (!dest || depth > 4) return undefined;
  const v = dest instanceof PDFRef ? lib.context.lookup(dest) : dest;
  if (v instanceof PDFArray) {
    const first = v.get(0);
    return first instanceof PDFRef ? first : undefined;
  }
  if (v instanceof PDFDict) return destTarget(lib, v.get(PDFName.of('D')), depth + 1);
  if (v instanceof PDFName) return destTarget(lib, namedDest(lib, v.decodeText()), depth + 1);
  if (v instanceof PDFString || v instanceof PDFHexString) return destTarget(lib, namedDest(lib, v.decodeText()), depth + 1);
  return undefined;
}

function annotTarget(lib: PDFDocument, annot: PDFDict): PDFRef | undefined {
  const dest = annot.get(PDFName.of('Dest'));
  if (dest) return destTarget(lib, dest);
  const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
  if (action && action.lookupMaybe(PDFName.of('S'), PDFName)?.decodeText() === 'GoTo') return destTarget(lib, action.get(PDFName.of('D')));
  return undefined;
}

/**
 * Antes de copiar páginas: remove das páginas `keep` as anotações cujo destino interno (/Dest ou ação GoTo,
 * direto ou nomeado) é uma página que NÃO vai ser exportada. Senão o `copyPages` do pdf-lib copiaria essa
 * página (e o seu conteúdo) para o ficheiro de saída. Devolve quantas anotações removeu.
 */
export function stripLinksToOtherPages(lib: PDFDocument, keep: Set<number>): number {
  const pages = lib.getPages();
  const pageRefs = new Set(pages.map(p => p.ref.tag));
  let removed = 0;
  // Walk every object reachable from exported pages, not just link annotations.
  // A page reference may occur in additional actions, nested actions or arbitrary dictionaries.
  const seen = new Set<PDFObject>();
  const clean = (obj: PDFObject | undefined): void => {
    if (!obj || seen.has(obj)) return;
    seen.add(obj);
    if (obj instanceof PDFRef) { if (!pageRefs.has(obj.tag)) clean(lib.context.lookup(obj)); return; }
    if (obj instanceof PDFStream) { clean(obj.dict); return; }
    if (obj instanceof PDFDict) {
      for (const [key, value] of obj.entries()) {
        // Page-tree parents are managed by copyPages and must not be traversed.
        if (key.decodeText() === 'Parent' && pages.some(page => page.node === obj)) continue;
        if (value instanceof PDFRef && pageRefs.has(value.tag)) { obj.delete(key); removed++; }
        else clean(value);
      }
    } else if (obj instanceof PDFArray) {
      for (let j = obj.size() - 1; j >= 0; j--) {
        const value = obj.get(j);
        if (value instanceof PDFRef && pageRefs.has(value.tag)) { obj.remove(j); removed++; }
        else clean(value);
      }
    }
  };
  for (const i of keep) {
    const page = pages[i];
    const annots = page?.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    const kept: PDFObject[] = [];
    for (let k = 0; k < annots.size(); k++) {
      const a = annots.lookupMaybe(k, PDFDict);
      const target = a ? annotTarget(lib, a) : undefined;
      if (target && pageRefs.has(target.tag)) { removed++; continue; }
      kept.push(annots.get(k));
    }
    if (kept.length !== annots.size()) page.node.set(PDFName.of('Annots'), lib.context.obj(kept));
  }
  for (const i of keep) clean(pages[i]?.node);
  return removed;
}

