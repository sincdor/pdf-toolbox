import { pt, en } from '../i18n/messages';
import { strToU8, zipSync } from 'fflate';
import { safeSourceText, safeTextOperators, type TextFragment } from './textConversion';
import { isSafeComparisonSource } from './compareSafety';
import type { Doc, PageRef, Sources } from './types';

/** Guard the read itself against redacted sources and identical reuploads. */
export async function safeTableSourceText<T>(doc: Doc, page: PageRef, sources: Sources, read: () => Promise<T[]>): Promise<T[]> {
  const source = page.src === null ? undefined : sources.get(page.src);
  if (!source || !isSafeComparisonSource(source, doc, sources)) return [];
  return safeSourceText(doc, page, read);
}

/** Permit black text and rules drawn before any text, but never covering fills or clipping. */
export function safeTableOperators(names: string[], args: unknown[][], strokeOps: number[]): boolean {
  let hasText = false;
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (['showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText'].includes(name)) hasText = true;
    if (name === 'setFillRGBColor') { if (args[i]?.[0] !== '#000000') return false; continue; }
    if (!hasText && ['paintImageXObject', 'paintInlineImageXObject', 'paintJpegXObject', 'paintImageMaskXObject', 'paintFormXObjectBegin', 'paintFormXObjectEnd'].includes(name)) continue;
    if (['setStrokeRGBColor', 'setLineWidth', 'setDash', 'setLineCap', 'setLineJoin', 'setMiterLimit'].includes(name)) continue;
    if (name === 'constructPath') { if (hasText || !strokeOps.includes(args[i]?.[0] as number)) return false; continue; }
    if (!safeTextOperators([name], [args[i]])) return false;
  }
  return true;
}


export { detectTables, tableRows } from './tableLayout';
export type { DetectedTable } from './tableLayout';
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function csv(tables: string[][][]): string {
  return '\ufeff' + tables.map(rows => rows.map(row => row.map(value => { const s = /^[\s]*[=+\-@\t\r]/.test(value) ? "'"+value : value; return '"'+s.replace(/"/g,'""')+'"'; }).join(',')).join('\r\n')).join('\r\n\r\n');
}
export function typed(value: string, lang: 'pt' | 'en' = 'en'): { value: string; style?: number; numeric: boolean } {
  const s = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const local = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
  const year = iso ? +iso[1] : local ? +local[3] : 0;
  const month = iso ? +iso[2] : local ? +(lang === 'pt' ? local[2] : local[1]) : 0;
  const day = iso ? +iso[3] : local ? +(lang === 'pt' ? local[1] : local[2]) : 0;
  if (year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return { value: String((date.getTime() - Date.UTC(1899,11,30)) / 86400000 - (date.getTime() < Date.UTC(1900,2,1) ? 1 : 0)), style: 1, numeric: true };
  }
  const pattern = lang === 'pt' ? /^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:[. ]\d{3})+)(?:,\d+)?$/ : /^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d+)?$/;
  if (pattern.test(s) && s.replace(/\D/g, '').length <= 15) {
    const normalized = lang === 'pt' ? s.replace(/[. ]/g, '').replace(',', '.') : s.replace(/,/g, '');
    if (Number.isFinite(Number(normalized))) return { value: normalized, numeric: true };
  }
  return { value, numeric:false };
}
function column(n: number): string { let s=''; for (n++; n; n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s; return s; }
export function xlsx(tables: string[][][], lang: 'pt' | 'en' = 'en', merges: string[][] = []): Uint8Array {
  if (!tables.length) throw new Error('No tables');
  const files: Record<string, Uint8Array> = {};
  const add = (name:string, value:string) => { files[name]=strToU8(value); };
  add('[Content_Types].xml', `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tables.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  add('_rels/.rels','<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  add('xl/workbook.xml',`<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${tables.map((_,i)=>`<sheet name="${xml((lang === 'pt' ? pt : en).tableConversion.sheetName(i+1))}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
  add('xl/_rels/workbook.xml.rels',`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tables.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${tables.length+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  add('xl/styles.xml','<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font/></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>');
  tables.forEach((rows,i)=>add(`xl/worksheets/sheet${i+1}.xml`,`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row,r)=>`<row r="${r+1}">${row.map((v,c)=>{ const t=typed(v, lang), ref=column(c)+(r+1); return t.numeric ? `<c r="${ref}"${t.style ? ` s="${t.style}"` : ''}><v>${t.value}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData>${merges[i]?.length ? `<mergeCells count="${merges[i].length}">${merges[i].map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : ''}</worksheet>`));
  return zipSync(files);
}

/** Extract axis-aligned stroked path bounds after applying the PDF graphics transform. */
export function rulingLines(names: string[], args: unknown[][], viewport: { convertToViewportPoint(x: number, y: number): number[] }): import('./tableLayout').Rule[] {
  type Matrix = [number, number, number, number, number, number];
  let m: Matrix = [1,0,0,1,0,0]; const stack: Matrix[] = []; const rules: import('./tableLayout').Rule[] = [];
  const point = (x:number,y:number) => viewport.convertToViewportPoint(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]);
  names.forEach((name,i) => {
    const a = args[i];
    if (name === 'save') stack.push([...m]);
    else if (name === 'restore') m = stack.pop() ?? m;
    else if (name === 'transform' && a?.length >= 6) {
      const [a0,b,c,d,e,f] = a as number[]; const [A,B,C,D,E,F] = m;
      m = [A*a0+C*b,B*a0+D*b,A*c+C*d,B*c+D*d,A*e+C*f+E,B*e+D*f+F];
    } else if (name === 'constructPath' && (a?.[0] === 20 || a?.[0] === 21)) {
      // PDF.js exposes a packed DrawOPS stream: move, line, cubic, quadratic, close.
      const paths = a[1] as ArrayLike<ArrayLike<number>> | undefined;
      const data = paths?.[0]; if (!data) return;
      let x = 0, y = 0, sx = 0, sy = 0;
      const segment = (nx: number, ny: number) => {
        const p = point(x,y), q = point(nx,ny);
        if (Math.abs(p[0]-q[0]) < 1 || Math.abs(p[1]-q[1]) < 1) rules.push({x1:p[0],y1:p[1],x2:q[0],y2:q[1]});
        x=nx; y=ny;
      };
      for (let j=0; j<data.length;) {
        const op=data[j++];
        if (op===0) { x=data[j++]; y=data[j++]; sx=x; sy=y; }
        else if (op===1) segment(data[j++],data[j++]);
        else if (op===2) { j+=4; x=data[j++]; y=data[j++]; }
        else if (op===3) { j+=2; x=data[j++]; y=data[j++]; }
        else if (op===4) segment(sx,sy);
        else break;
      }
    }
  });
  return rules;
}
