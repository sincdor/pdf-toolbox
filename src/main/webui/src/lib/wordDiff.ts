export type DiffPart = { kind: 'same' | 'add' | 'remove'; text: string };
export function wordDiff(a: string, b: string): DiffPart[] {
  const left = a.match(/\S+/g) ?? [], right = b.match(/\S+/g) ?? [];
  // Linear-space LCS avoids allocating a quadratic matrix for long PDF pages.
  function lcs(x: string[], y: string[]): string[] {
    if (!x.length || !y.length) return [];
    if (x.length === 1) return y.includes(x[0]) ? [x[0]] : [];
    const lengths = (a: string[], b: string[]) => { let prev = new Uint32Array(b.length + 1); for (const word of a) { const row = new Uint32Array(b.length + 1); for (let j = 1; j <= b.length; j++) row[j] = word === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]); prev = row; } return prev; };
    const mid = Math.floor(x.length / 2), f = lengths(x.slice(0, mid), y), r = lengths(x.slice(mid).reverse(), [...y].reverse());
    let split = 0; for (let j = 1; j <= y.length; j++) if (f[j] + r[y.length - j] > f[split] + r[y.length - split]) split = j;
    return [...lcs(x.slice(0, mid), y.slice(0, split)), ...lcs(x.slice(mid), y.slice(split))];
  }
  const common = lcs(left, right), result: DiffPart[] = []; let i = 0, j = 0;
  const add = (kind: DiffPart['kind'], text: string) => { const last = result[result.length - 1]; if (last?.kind === kind) last.text += ' ' + text; else result.push({ kind, text }); };
  for (const word of common) { while (left[i] !== word) add('remove', left[i++]); while (right[j] !== word) add('add', right[j++]); add('same', word); i++; j++; }
  while (i < left.length) add('remove', left[i++]); while (j < right.length) add('add', right[j++]);
  return result;
}
