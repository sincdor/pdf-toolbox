import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Messages } from '../i18n/messages';
import { A4 } from './geometry';
import { mkCanvas } from './util';

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function header(page: PDFPage, bold: PDFFont, font: PDFFont, title: string, label: string) {
  const [W, H] = [page.getWidth(), page.getHeight()];
  page.drawRectangle({ x: 0, y: H - 70, width: W, height: 70, color: rgb(0.17, 0.35, 0.76) });
  page.drawText(title, { x: 50, y: H - 45, size: 18, font: bold, color: rgb(1, 1, 1) });
  page.drawText(label, { x: W - 50 - font.widthOfTextAtSize(label, 10), y: 30, size: 10, font, color: rgb(0.45, 0.45, 0.5) });
}

/** Documentos de exemplo, no idioma ativo, para experimentar a aplicação sem ficheiros próprios. */
export async function makeDemoFiles(t: Messages): Promise<File[]> {
  const d = t.demo;
  const contract = await PDFDocument.create();
  const font = await contract.embedFont(StandardFonts.Helvetica);
  const bold = await contract.embedFont(StandardFonts.HelveticaBold);
  const n = 3;
  for (let i = 1; i <= n; i++) {
    const page = contract.addPage(A4);
    const W = page.getWidth();
    header(page, bold, font, d.contractTitle, d.pageLabel(i, n));
    let y = page.getHeight() - 120;
    for (let c = 1; c <= 3; c++) {
      const k = (i - 1) * 3 + c;
      page.drawText(d.clause(k), { x: 50, y, size: 13, font: bold });
      y -= 22;
      for (const l of wrap(d.body, font, 11, W - 100)) { page.drawText(l, { x: 50, y, size: 11, font, color: rgb(0.2, 0.2, 0.25) }); y -= 16; }
      y -= 18;
    }
    // caixa para a rubrica em todas as páginas
    page.drawRectangle({ x: W - 170, y: 60, width: 120, height: 50, borderColor: rgb(0.7, 0.7, 0.75), borderWidth: 1, borderDashArray: [3, 3] });
    page.drawText(d.initials, { x: W - 165, y: 98, size: 8, font, color: rgb(0.5, 0.5, 0.55) });
    if (i === n) {
      page.drawText(d.signatureLine, { x: 50, y: 200, size: 12, font });
      page.drawLine({ start: { x: 50 + font.widthOfTextAtSize(d.signatureLine, 12) + 8, y: 198 }, end: { x: 340, y: 198 }, thickness: 0.8 });
      page.drawText(d.dateLine, { x: 50, y: 165, size: 12, font });
      page.drawLine({ start: { x: 50 + font.widthOfTextAtSize(d.dateLine, 12) + 8, y: 163 }, end: { x: 220, y: 163 }, thickness: 0.8 });
    }
  }

  const annex = await PDFDocument.create();
  const af = await annex.embedFont(StandardFonts.Helvetica);
  const ab = await annex.embedFont(StandardFonts.HelveticaBold);
  const ap = annex.addPage(A4);
  header(ap, ab, af, d.annexTitle, d.pageLabel(1, 1));
  let y = ap.getHeight() - 130;
  for (const l of wrap(d.annexText, ab, 16, ap.getWidth() - 100)) { ap.drawText(l, { x: 50, y, size: 16, font: ab, color: rgb(0.75, 0.25, 0.1) }); y -= 24; }
  ap.setRotation(degrees(90)); // de lado de propósito, para ensinar a rodar

  const file = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name, { type: 'application/pdf' });
  return [file(await contract.save(), d.contractFile), file(await annex.save(), d.annexFile)];
}

/** Assinatura de exemplo escrita com uma fonte cursiva do sistema, com um traço por baixo. */
export function sampleSignatureCanvas(name: string): HTMLCanvasElement {
  const c = mkCanvas(900, 300);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = ctx.strokeStyle = '#111';
  ctx.font = 'italic 120px "Segoe Script", "Brush Script MT", "URW Chancery L", "Z003", cursive';
  ctx.textBaseline = 'alphabetic';
  ctx.save();
  ctx.translate(60, 190);
  ctx.rotate(-0.06);
  ctx.fillText(name, 0, 0);
  ctx.restore();
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(70, 235);
  ctx.bezierCurveTo(300, 205, 520, 250, 820, 200);
  ctx.stroke();
  return c;
}
