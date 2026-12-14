import type { TextFragment } from './textConversion';

export interface Rule { x1: number; y1: number; x2: number; y2: number }
export interface DetectedTable { page: number; fragments: TextFragment[]; boundaries: number[]; grid?: { xs: number[]; ys: number[]; vertical: Rule[] } }
/** Find consecutive rows with at least two separately positioned text runs. */
export function detectTables(fragments: TextFragment[], page: number, rules: Rule[] = []): DetectedTable[] {
  const horizontal = rules.filter(r => Math.abs(r.y1-r.y2) < 1 && Math.abs(r.x1-r.x2) > 4);
  const vertical = rules.filter(r => Math.abs(r.x1-r.x2) < 1 && Math.abs(r.y1-r.y2) > 4);
  const found: DetectedTable[] = [];
  if (horizontal.length >= 2 && vertical.length >= 2) {
    // Connected ruling segments form independent grids, even on the same page.
    const all = [...horizontal, ...vertical]; const seen = new Set<Rule>();
    const touches = (a: Rule, b: Rule) => Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2)) <= Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2))+1 && Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2)) <= Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2))+1;
    const unique = (values: number[]) => values.sort((a,b)=>a-b).filter((v,i,a)=>!i || v-a[i-1]>1);
    for (const rule of all) {
      if (seen.has(rule)) continue;
      const group = [rule]; seen.add(rule);
      for (let i=0;i<group.length;i++) for (const other of all) if (!seen.has(other) && touches(group[i],other)) { seen.add(other); group.push(other); }
      const vs=vertical.filter(r=>group.includes(r)), hs=horizontal.filter(r=>group.includes(r));
      const xs=unique(vs.map(r=>(r.x1+r.x2)/2)), ys=unique(hs.map(r=>(r.y1+r.y2)/2));
      if (xs.length<2 || ys.length<2) continue;
      const inside=fragments.filter(f=>f.x+f.w/2>=xs[0]-1 && f.x+f.w/2<=xs.at(-1)!+1 && f.y+f.h/2>=ys[0]-1 && f.y+f.h/2<=ys.at(-1)!+1);
      if (inside.length) found.push({page, fragments:inside, boundaries:xs.slice(1,-1), grid:{xs,ys,vertical:vs}});
    }
  }
  const used = new Set(found.flatMap(t => t.fragments));
  const items = fragments.filter(f => !used.has(f) && f.text.trim() && [f.x,f.y,f.w,f.h].every(Number.isFinite) && f.h > 0).sort((a,b) => a.y-b.y || a.x-b.x);
  const rows: TextFragment[][] = [];
  for (const f of items) { const row = rows.find(r => Math.abs(r[0].y-f.y) <= Math.min(r[0].h,f.h)*0.5); if (row) row.push(f); else rows.push([f]); }
  rows.forEach(r => r.sort((a,b) => a.x-b.x));
  const tables: DetectedTable[] = []; let group: TextFragment[][] = [];
  const flush = () => {
    if (group.length >= 2) {
      const starts = group.flatMap(r => r.map(f => f.x)).sort((a,b) => a-b); const clusters: number[][] = [];
      for (const x of starts) { const c = clusters.find(c => Math.abs(c[0]-x) < 8); if (c) c.push(x); else clusters.push([x]); }
      const columns = clusters.filter(c => c.length >= 2).map(c => c.reduce((a,b) => a+b,0)/c.length).sort((a,b) => a-b);
      // A gap shared by every row also identifies right-aligned columns whose starts vary.
      let gaps = group[0].slice(1).map((f, i) => [group[0][i].x + group[0][i].w, f.x] as [number, number]).filter(([a,b]) => b-a >= 4);
      for (const row of group.slice(1)) {
        const rowGaps = row.slice(1).map((f, i) => [row[i].x + row[i].w, f.x] as [number, number]);
        gaps = gaps.flatMap(([a,b]) => rowGaps.map(([c,d]) => [Math.max(a,c), Math.min(b,d)] as [number,number]).filter(([c,d]) => d-c >= 4));
      }
      const boundaries = gaps.map(([a,b]) => (a+b)/2);
      if (!boundaries.length && columns.length >= 2) boundaries.push(...columns.slice(1).map((x,i) => (columns[i]+x)/2));
      const firstY = group[0][0].y;
      const spanning = rows.some(r => r.length === 1 && r[0].y < firstY && firstY-r[0].y <= r[0].h*2.5 && boundaries.some(x => r[0].x < x && r[0].x+r[0].w > x));
      const numeric = group.flat().some(f => /^[+-]?(?:\d+[.,/:-]?)+%?$/.test(f.text.trim()));
      const compact = gaps.some(([a,b]) => b-a <= Math.max(...group.flat().map(f=>f.h))*2);
      if (boundaries.length && (numeric || spanning || compact)) tables.push({ page, fragments: group.flat(), boundaries });
    }
    group = [];
  };
  for (let ri = 0; ri < rows.length; ri++) { const row = rows[ri]; if (row.length < 2 || (group.length && row[0].y-group[group.length-1][0].y > Math.max(row[0].h,group[group.length-1][0].h)*2.5)) flush(); if (row.length >= 2) group.push(row); } flush();
  for (const table of tables) {
    const first = Math.min(...table.fragments.map(f => f.y));
    const header = rows.filter(r => r.length === 1 && r[0].y < first && first-r[0].y <= r[0].h*2.5 && table.boundaries.some(x => r[0].x < x && r[0].x+r[0].w > x)).pop();
    if (header) table.fragments.unshift(...header);
  }
  return [...found, ...tables].sort((a,b) => Math.min(...a.fragments.map(f=>f.y))-Math.min(...b.fragments.map(f=>f.y)));
}
export function tableCells(table: DetectedTable): TextFragment[][][] {
  const bounds = [...table.boundaries].sort((a,b) => a-b); const rows: { y: number; h: number; cells: TextFragment[][] }[] = [];
  for (const f of [...table.fragments].sort((a,b) => a.y-b.y || a.x-b.x)) {
    let row = rows.find(r => Math.abs(r.y-f.y) <= Math.min(r.h,f.h)*0.5);
    if (!row) { row = { y:f.y, h:f.h, cells:Array.from({length:bounds.length+1}, () => []) }; rows.push(row); }
    let col = bounds.findIndex(x => f.x < x); if (col < 0) col = bounds.length;
    if (table.grid && Math.abs(f.y - Math.min(...table.fragments.map(item=>item.y))) <= f.h*.5) {
      for (const merge of headerMerges(table)) {
        const match = /^([A-Z]+)1:([A-Z]+)1$/.exec(merge); if (!match) continue;
        const number = (s:string) => [...s].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
        const start=number(match[1]), end=number(match[2]); if (col>=start && col<=end) col=start;
      }
    }
    row.cells[col].push(f);
  }
  return rows.map(r => r.cells);
}
export function tableRows(table: DetectedTable): string[][] {
  return tableCells(table).map(row => row.map(cell => cell.map(f => f.text.trim()).join(' '))); 
}

/** Infer a merged first-row header only when its drawn text crosses a column boundary. */
export function headerMerges(table: DetectedTable): string[] {
  const bounds = [...table.boundaries].sort((a,b) => a-b);
  const firstY = Math.min(...table.fragments.map(f => f.y));
  const headers = table.fragments.filter(f => Math.abs(f.y-firstY) <= f.h * .5);
  const column = (n: number) => { let s = ''; for (n++; n; n = Math.floor((n-1)/26)) s = String.fromCharCode(65+(n-1)%26)+s; return s; };
  if (table.grid && table.grid.ys.length >= 2) {
    const { xs, ys, vertical } = table.grid;
    const missing = bounds.map(x => !vertical.some(r => Math.abs((r.x1+r.x2)/2-x)<1 && Math.min(r.y1,r.y2)<=ys[0]+1 && Math.max(r.y1,r.y2)>=ys[1]-1));
    const result: string[] = [];
    for (let i=0;i<missing.length;) {
      if (!missing[i]) { i++; continue; }
      const start=i; while (i<missing.length && missing[i]) i++;
      if (headers.some(f => f.x+f.w/2>=xs[start] && f.x+f.w/2<=xs[i+1])) result.push(`${column(start)}1:${column(i)}1`);
    }
    if (result.length) return result;
  }
  return headers.flatMap(f => {
    const start = bounds.filter(x => x <= f.x).length;
    const end = bounds.filter(x => x < f.x + f.w).length;
    return end > start && !headers.some(other => other !== f && bounds.filter(x => x <= other.x).length > start && bounds.filter(x => x <= other.x).length <= end) ? [`${column(start)}1:${column(end)}1`] : [];
  });
}
