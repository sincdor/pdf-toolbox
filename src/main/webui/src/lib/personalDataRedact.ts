import { pageGeom } from './geometry';
import { clampRect, type PersonalDataFinding } from './personalDataBoxes';
import type { Doc, Placement, Sources } from './types';
import { addPlacement, newSeed, uid } from './workspace';

export type PageFinding = PersonalDataFinding & { pageId: string };

/**
 * Adds secure redaction boxes (the same `redact` placements the manual tool creates, so export rasterises the pages)
 * for the selected findings. Pages that no longer exist are skipped; boxes are clamped to the page and exact duplicates
 * of existing redactions are not added twice. Returns the new document and what was added.
 */
export function redactFindings(doc: Doc, sources: Sources, findings: PageFinding[], selected: ReadonlySet<string>): { doc: Doc; boxes: number; pages: number } {
  let next = doc, boxes = 0;
  const touched = new Set<string>();
  for (const f of findings) {
    if (!selected.has(f.id)) continue;
    const page = next.pages.find(p => p.id === f.pageId);
    if (!page) continue;
    const g = pageGeom(page, sources);
    for (const rect of f.rects) {
      const r = clampRect(rect, g.width, g.height);
      if (!r) continue;
      if (next.placements.some(p => p.kind === 'redact' && p.pageId === page.id && Math.abs(p.x - r.x) < 0.01 && Math.abs(p.y - r.y) < 0.01 && Math.abs(p.w - r.w) < 0.01 && Math.abs(p.h - r.h) < 0.01)) continue;
      const placement: Placement = { id: uid(), pageId: page.id, kind: 'redact', sigId: '', ...r, color: 'black', pressure: 0.5, variation: 0, tilt: 0, jitter: 0, seed: newSeed(), rot: 0 };
      next = addPlacement(next, placement);
      boxes++; touched.add(page.id);
    }
  }
  return { doc: next, boxes, pages: touched.size };
}
