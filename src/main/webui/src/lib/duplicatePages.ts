/** Grayscale thumbnails and optional locally extracted text remain in memory only. */
export interface PageFingerprint { id: string; width: number; height: number; pixels: Uint8Array; hash: bigint; marked: boolean; text?: string; content?: string; blank: boolean }
export interface DuplicateGroup { pages: PageFingerprint[]; exact: boolean; confidence: 'identical' | 'verySimilar' | 'similar' }
export interface Comparison { exact: boolean; distance: number; mean: number; changed: number; contentMatch?: boolean }

export function fingerprint(id: string, rgba: Uint8ClampedArray, width: number, height: number, marked: boolean, text?: string, content?: string): PageFingerprint {
  if (width < 9 || height < 8 || rgba.length !== width * height * 4) throw new Error('Invalid thumbnail');
  const pixels = new Uint8Array(width * height);
  let ink = 0;
  for (let i = 0; i < pixels.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    pixels[i] = Math.round((rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) * a + 255 * (1 - a));
    if (pixels[i] < 240) ink++;
  }
  let hash = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const row = Math.floor((y + 0.5) * height / 8) * width;
    const left = Math.floor(x * (width - 1) / 8), right = Math.floor((x + 1) * (width - 1) / 8);
    hash = (hash << 1n) | BigInt(pixels[row + left] > pixels[row + right]);
  }
  return { id, width, height, pixels, hash, marked, content, text: text?.normalize('NFC').replace(/\s+/g, ' ').trim() || undefined, blank: ink === 0 };
}

/** Calculate each pair once; the cached metrics support all slider values. */
export function measurePages(a: PageFingerprint, b: PageFingerprint): Comparison | null {
  if (a.width !== b.width || a.height !== b.height || a.blank !== b.blank || (a.text && b.text && a.text !== b.text)) return null;
  let bits = a.hash ^ b.hash, distance = 0;
  while (bits) { distance++; bits &= bits - 1n; }
  if (distance > 6) return null;
  let diff = 0, changed = 0;
  for (let i = 0; i < a.pixels.length; i++) { const d = Math.abs(a.pixels[i] - b.pixels[i]); diff += d; if (d > 20) changed++; }
  return { exact: diff === 0, contentMatch: !!a.content && a.content === b.content && !a.marked && !b.marked, distance, mean: diff / a.pixels.length, changed: changed / a.pixels.length };
}
export function matchComparison(c: Comparison | null, sensitivity: number): 'exact' | 'verySimilar' | 'similar' | null {
  if (!c) return null;
  if (c.exact) return c.contentMatch ? 'exact' : 'verySimilar';
  const level = Math.max(0, Math.min(1, sensitivity));
  return c.distance <= 2 + level * 4 && c.mean <= 2 + level * 3 && c.changed <= 0.01 + level * 0.02 ? 'similar' : null;
}
export function comparePages(a: PageFingerprint, b: PageFingerprint, sensitivity: number) { return matchComparison(measurePages(a, b), sensitivity); }
export function groupDuplicates(pages: PageFingerprint[], sensitivity: number, compare = comparePages): DuplicateGroup[] {
  const used = new Set<string>(), groups: DuplicateGroup[] = [];
  for (let i = 0; i < pages.length; i++) {
    const first = pages[i]; if (used.has(first.id)) continue;
    const members = [first]; let exact = true; let confidence: DuplicateGroup['confidence'] = 'identical';
    for (let j = i + 1; j < pages.length; j++) {
      if (used.has(pages[j].id)) continue;
      const match = compare(first, pages[j], sensitivity);
      if (match) { members.push(pages[j]); used.add(pages[j].id); if (match !== 'exact') exact = false; if (match === 'similar') confidence = 'similar'; else if (match === 'verySimilar' && confidence === 'identical') confidence = 'verySimilar'; }
    }
    if (members.length > 1) { used.add(first.id); groups.push({ pages: members, exact, confidence }); }
  }
  return groups;
}
export function suggestedDuplicates(groups: { pages: { id: string; marked: boolean }[] }[]): Set<string> {
  return new Set(groups.flatMap(g => g.pages.slice(1).filter(p => !p.marked).map(p => p.id)));
}
