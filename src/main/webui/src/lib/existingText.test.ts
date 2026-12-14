import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { resolveSafeFont } from './contentSafety';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { findExistingRuns, makeContentEdit } from './existingText';
import { buildPdf } from './build';
import { historyReducer, type HistoryState } from './history';
import type { Source, Doc } from './types';

describe('existing text workflow', () => {
  it('maps a run, preserves history and exports replacement without changing the source', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([300, 300]);
    page.drawText('Hello', { x: 40, y: 200, font: await pdf.embedFont(StandardFonts.Helvetica), size: 16 });
    const bytes = await pdf.save(), original = bytes.slice();
    const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'test.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const runs = await findExistingRuns(source, 0, 0, false);
    expect(runs[0].edit).toBeDefined();
    const edit = await makeContentEdit(runs[0].edit!, 'p', 'World');
    expect(edit).toBeDefined();
    expect(await makeContentEdit(runs[0].edit!, 'p', '🙂')).toBeUndefined();
    const doc: Doc = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [] };
    let state: HistoryState = { past: [], present: doc, future: [], key: null };
    state = historyReducer(state, { type: 'commit', fn: d => ({ ...d, contentEdits: [edit!] }) });
    state = historyReducer(state, { type: 'undo' }); expect(state.present.contentEdits).toBeUndefined();
    state = historyReducer(state, { type: 'redo' });
    const output = await buildPdf(state.present, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('World'); expect(text).not.toContain('Hello');
    expect(bytes).toEqual(original);
    await result.destroy(); await task.destroy();
  });
  it('preserves the start and following text position with leading TJ kerning', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    page.drawText('X', { font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
    const key = fonts.keys()[0].decodeText();
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(`BT /${key} 12 Tf 1 0 0 1 40 200 Tm [50 (Hello)] TJ /${key} 14 Tf (Next) Tj ET`)));
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'kern.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const original = (await (await (await task.promise).getPage(1)).getTextContent()).items.filter((x): x is Extract<typeof x, { str: string }> => 'str' in x && !!x.str);
    const run = (await findExistingRuns(source, 0, 0, false)).find(r => r.text.includes('Hello'))!;
    expect(run.edit).toBeDefined();
    const edit = await makeContentEdit(run.edit!, 'p', 'World');
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const changed = (await (await (await result.promise).getPage(1)).getTextContent()).items.filter((x): x is Extract<typeof x, { str: string }> => 'str' in x && !!x.str);
    expect(changed[0].transform[4]).toBeCloseTo(original[0].transform[4], 3);
    expect(changed[1].transform[4]).toBeCloseTo(original[1].transform[4], 3);
    await result.destroy(); await task.destroy();
  });
  it('preserves the translated missing-glyph error through vector export', async () => {
    const pdf = await PDFDocument.create(); pdf.addPage([300, 300]).drawText('Hello', { x: 40, y: 200 });
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'test.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const run = (await findExistingRuns(source, 0, 0, false))[0];
    const edit = (await makeContentEdit(run.edit!, 'p', 'World'))!;
    const { AppError, errorText } = await import('./errors'); const { en, pt } = await import('../i18n/messages');
    const error = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [{ ...edit, text: '🙂' }] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] }).catch(e => e);
    expect(error).toBeInstanceOf(AppError); expect(errorText(error, en)).toBe(en.existingText.missing); expect(errorText(error, pt)).toBe(pt.existingText.missing);
    await task.destroy();
  });
  it('reports composite Identity-H text as unsupported', async () => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage([300, 300]);
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0041> <0041> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const descendant = pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Helvetica', CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 }, DW: 600 }));
    const font = pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'Helvetica', Encoding: 'Identity-H', DescendantFonts: [descendant], ToUnicode: pdf.context.register(pdf.context.flateStream(cmap)) }));
    page.node.set(PDFName.of('Resources'), pdf.context.obj({ Font: { F1: font } }));
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream('BT /F1 18 Tf 1 0 0 1 40 200 Tm <0041> Tj ET')));
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'identity.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    expect((await findExistingRuns(source, 0, 0, false)).find(run => run.text === 'A')?.reason).toBe('unsupported');
    await task.destroy();
  });
  it('never extracts text from a sensitive source', async () => {
    const source = { pdf: { getPage: () => { throw new Error('must not read'); } } } as unknown as Source;
    expect(await findExistingRuns(source, 0, 0, true)).toEqual([]);
  });
  it('edits multi-string TJ using Standard encoding and compatible differences', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('X', { font });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const resources = page.node.Resources()!;
    const fonts = resources.lookup(PDFName.of('Font'), PDFDict);
    const key = fonts.keys()[0]; const dict = fonts.lookup(key, PDFDict);
    dict.set(PDFName.of('Encoding'), pdf.context.obj({ Type: 'Encoding', BaseEncoding: 'StandardEncoding', Differences: [72, PDFName.of('H')] }));
    const stream = `BT /${key.decodeText()} 16 Tf 1 0 0 1 40 200 Tm [(He) -10 <6C6C6F>] TJ ET`;
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(stream)));
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'test.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const runs = await findExistingRuns(source, 0, 0, false); expect(runs[0].text).toBe('Hello'); expect(runs[0].edit).toBeDefined();
    const edit = await makeContentEdit(runs[0].edit!, 'p', 'World'); expect(edit).toBeDefined();
    const doc: Doc = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] };
    const output = await buildPdf(doc, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('World'); expect(text).not.toContain('Hello');
    await result.destroy(); await task.destroy();
  });
  it('rejects unverified TrueType glyph coverage', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage(); const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Hello', { font }); pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict); const dict = fonts.lookup(fonts.keys()[0], PDFDict);
    dict.set(PDFName.of('Subtype'), PDFName.of('TrueType')); dict.set(PDFName.of('FirstChar'), PDFNumber.of(32));
    const widths = pdf.context.obj(Array(96).fill(500)); dict.set(PDFName.of('Widths'), widths as PDFArray);
    const descriptor = pdf.context.obj({ FontFile2: pdf.context.flateStream('dummy') }); dict.set(PDFName.of('FontDescriptor'), descriptor);
    expect(resolveSafeFont(page, fonts.keys()[0].decodeText())).toBeUndefined();
  });

  it('edits a real embedded TrueType font with verified glyph coverage', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    page.drawText('Hello', { font: await pdf.embedFont(StandardFonts.Helvetica), x: 40, y: 200 });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
    const dict = fonts.lookup(fonts.keys()[0], PDFDict);
    const fontBytes = await readFile('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf');
    dict.set(PDFName.of('Subtype'), PDFName.of('TrueType'));
    dict.set(PDFName.of('FirstChar'), PDFNumber.of(32));
    dict.set(PDFName.of('Widths'), pdf.context.obj(Array(96).fill(500)) as PDFArray);
    dict.set(PDFName.of('FontDescriptor'), pdf.context.obj({ Type: 'FontDescriptor', FontName: 'LiberationSans', Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 900, Descent: -200, CapHeight: 700, StemV: 80, FontFile2: pdf.context.flateStream(fontBytes) }));
    const bytes = await pdf.save();
    const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'embedded.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const runs = await findExistingRuns(source, 0, 0, false);
    const run = runs.find(r => r.text === 'Hello')!;
    expect(run.edit).toBeDefined();
    expect(await makeContentEdit(run.edit!, 'p', '🙂')).toBeUndefined();
    const edit = await makeContentEdit(run.edit!, 'p', 'World');
    expect(edit).toBeDefined();
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('World'); expect(text).not.toContain('Hello');
    await result.destroy(); await task.destroy();
  });
  it('resolves embedded Type 1 glyphs only when present in CharStrings', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage();
    page.drawText('Hello', { font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict); const key = fonts.keys()[0];
    const dict = fonts.lookup(key, PDFDict);
    const prefix = Buffer.from('%!PS\ncurrentfile eexec\n');
    const plain = Buffer.from('abcd/CharStrings 3 dict dup begin\n/.notdef 1 RD x ND\n/H 1 RD y ND\n/e 1 RD z ND');
    let seed = 55665;
    const encrypted = Uint8Array.from(plain, value => { const cipher = value ^ (seed >> 8); seed = ((cipher + seed) * 52845 + 22719) & 65535; return cipher; });
    const program = new Uint8Array(prefix.length + encrypted.length); program.set(prefix); program.set(encrypted, prefix.length);
    dict.set(PDFName.of('FirstChar'), PDFNumber.of(32));
    dict.set(PDFName.of('Widths'), pdf.context.obj(Array(96).fill(500)) as PDFArray);
    dict.set(PDFName.of('FontDescriptor'), pdf.context.obj({ FontFile: pdf.context.flateStream(program) }));
    const font = resolveSafeFont(page, key.decodeText());
    expect(font?.chars[72]).toBe('H'); expect(font?.chars[101]).toBe('e'); expect(font?.chars[87]).toBe('');
  });
  it('edits and reloads a real embedded Type 1 font', async () => {
    const pfb = await readFile('src/lib/fixtures/type1/NimbusSans.pfb');
    const segments: Buffer[] = []; let offset = 0;
    while (pfb[offset] === 128 && pfb[offset + 1] !== 3) {
      const length = pfb.readUInt32LE(offset + 2); segments.push(pfb.subarray(offset + 6, offset + 6 + length)); offset += 6 + length;
    }
    expect(segments.length).toBeGreaterThanOrEqual(2);
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    page.drawText('Hello', { font: await pdf.embedFont(StandardFonts.Helvetica), x: 40, y: 200 });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict); const dict = fonts.lookup(fonts.keys()[0], PDFDict);
    dict.set(PDFName.of('BaseFont'), PDFName.of('NimbusSanL-Regu'));
    dict.set(PDFName.of('FirstChar'), PDFNumber.of(32)); dict.set(PDFName.of('LastChar'), PDFNumber.of(127));
    dict.set(PDFName.of('Widths'), pdf.context.obj(Array(96).fill(500)) as PDFArray);
    const program = pdf.context.flateStream(Buffer.concat(segments), { Length1: segments[0].length, Length2: segments[1].length, Length3: segments[2]?.length ?? 0 });
    dict.set(PDFName.of('FontDescriptor'), pdf.context.obj({ Type: 'FontDescriptor', FontName: 'NimbusSanL-Regu', Flags: 32, FontBBox: [-174, -285, 1022, 953], ItalicAngle: 0, Ascent: 729, Descent: -218, CapHeight: 729, StemV: 80, FontFile: pdf.context.register(program) }));
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'type1.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const run = (await findExistingRuns(source, 0, 0, false)).find(r => r.text === 'Hello')!;
    expect(run.edit).toBeDefined(); const edit = await makeContentEdit(run.edit!, 'p', 'World'); expect(edit).toBeDefined();
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('World'); expect(text).not.toContain('Hello');
    await result.destroy(); await task.destroy();
  });
  it('rejects text used for clipping', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    page.drawText('Hello', { x: 40, y: 200, font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
    const key = fonts.keys()[0].decodeText();
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(`BT /${key} 16 Tf 7 Tr 1 0 0 1 40 200 Tm (Hello) Tj ET`)));
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'clip.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    expect((await findExistingRuns(source, 0, 0, false)).find(r => r.text === 'Hello')?.reason).toBe('unsupported');
    await task.destroy();
  });
  it('positions rotated text and permits page text alongside an image and form', async () => {
    const formPdf = await PDFDocument.create(); formPdf.addPage([100, 100]).drawText('Form');
    const pdf = await PDFDocument.create(); const page = pdf.addPage([300, 300]);
    const image = await pdf.embedPng(Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXkAAAAASUVORK5CYII=', 'base64')));
    page.drawImage(image, { x: 5, y: 5, width: 10, height: 10 });
    const [form] = await pdf.embedPdf(await formPdf.save()); page.drawPage(form, { x: 150, y: 150 });
    page.drawText('Hello', { x: 40, y: 100, size: 16, rotate: degrees(90), font: await pdf.embedFont(StandardFonts.Helvetica) });
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'image.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const runs = await findExistingRuns(source, 0, 0, false); const hello = runs.find(r => r.text === 'Hello')!;
    expect(hello.edit).toBeDefined(); expect(hello.height).toBeGreaterThan(hello.width); expect(hello.y).toBeLessThan(200); expect(hello.x).toBeLessThan(40);
    expect(runs.find(r => r.text === 'Form')?.edit?.formPath).toBeDefined();
    const edit = await makeContentEdit(hello.edit!, 'p', 'World');
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('World'); expect(text).not.toContain('Hello'); expect(text).toContain('Form');
    await result.destroy(); await task.destroy();
  });

  it('splits adjacent show operators in a merged item and exports an edit with an unrelated checkbox', async () => {
    let pdf = await PDFDocument.create(); let page = pdf.addPage([300, 300]);
    page.drawText('X', { font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf.getForm().createCheckBox('check').addToPage(page, { x: 10, y: 10 });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict), key = fonts.keys()[0].decodeText();
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(`BT /${key} 16 Tf 1 0 0 1 40 200 Tm (Total: ) Tj (100) Tj ( EUR) Tj ET`)));
    const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'fields.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }], fields: [[{ name: 'check' } as never]] };
    const items = (await (await (await task.promise).getPage(1)).getTextContent()).items.filter(x => 'str' in x && x.str);
    expect(items).toHaveLength(1);
    const runs = await findExistingRuns(source, 0, 0, false);
    expect(runs.map(r => r.text)).toEqual(['Total: ', '100', ' EUR']);
    expect(runs.every(r => r.edit)).toBe(true);
    expect(runs[1].x).toBeGreaterThan(runs[0].x + runs[0].width - 1);
    const edit = await makeContentEdit(runs[1].edit!, 'p', '250');
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit!] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('250'); expect(text).not.toContain('100');
    await result.destroy(); await task.destroy();
  });
  it('accepts compatible ToUnicode mappings and rejects conflicting mappings', async () => {
    let pdf = await PDFDocument.create(), page = pdf.addPage(); page.drawText('Hello', { font: await pdf.embedFont(StandardFonts.Helvetica) }); pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict), key = fonts.keys()[0], font = fonts.lookup(key, PDFDict);
    font.set(PDFName.of('ToUnicode'), pdf.context.flateStream('1 beginbfchar <48> <0048> endbfchar 1 beginbfrange <65> <66> <0065> endbfrange'));
    expect(resolveSafeFont(page, key.decodeText())).toBeDefined();
    font.set(PDFName.of('ToUnicode'), pdf.context.flateStream('1 beginbfchar <48> <0058> endbfchar'));
    expect(resolveSafeFont(page, key.decodeText())).toBeUndefined();
  });
  it('does not label unsupported page text as shared when an unrelated image is invoked', async () => {
    let pdf = await PDFDocument.create(), page = pdf.addPage([300, 300]);
    const image = await pdf.embedPng(Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXkAAAAASUVORK5CYII=', 'base64')));
    page.drawImage(image, { x: 5, y: 5 }); page.drawText('Hidden', { x: 40, y: 200 }); pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict), font = fonts.lookup(fonts.keys()[0], PDFDict);
    font.set(PDFName.of('ToUnicode'), pdf.context.flateStream('1 beginbfchar <48> <0058> endbfchar'));
    const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'image.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    expect((await findExistingRuns(source, 0, 0, false))[0].reason).toBe('unsupported');
    await task.destroy();
  });

  it('refuses fonts changed by ExtGState until an explicit Tf restores the font', async () => {
    let pdf = await PDFDocument.create(), page = pdf.addPage([300, 300]);
    page.drawText('X', { font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const resources = page.node.Resources()!, fonts = resources.lookup(PDFName.of('Font'), PDFDict);
    const key = fonts.keys()[0], mac = pdf.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'MacRomanEncoding' });
    resources.set(PDFName.of('ExtGState'), pdf.context.obj({ GS1: { Type: 'ExtGState', Font: [pdf.context.register(mac), 16] } }));
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(`BT /${key.decodeText()} 16 Tf /GS1 gs 1 0 0 1 40 200 Tm (Hello) Tj ET`)));
    const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'gs.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    expect((await findExistingRuns(source, 0, 0, false))[0].reason).toBe('unsupported');
    await task.destroy();
  });
  it('maps TJ inferred spaces and warns based on width after leading positioning', async () => {
    let pdf = await PDFDocument.create(), page = pdf.addPage([300, 300]);
    page.drawText('X', { font: await pdf.embedFont(StandardFonts.Helvetica) });
    pdf = await PDFDocument.load(await pdf.save()); page = pdf.getPage(0);
    const key = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).keys()[0].decodeText();
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(`BT /${key} 18 Tf 1 0 0 1 40 220 Tm [(Total:) -500 (100) -500 (EUR)] TJ 1 0 0 1 40 180 Tm [-500 (Hello)] TJ ET`)));
    const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'tj.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const runs = await findExistingRuns(source, 0, 0, false);
    const total = runs.find(r => r.text === 'Total: 100 EUR')!;
    expect(total.edit).toBeDefined();
    const edit = (await makeContentEdit(total.edit!, 'p', 'Total: 250 EUR'))!;
    const hello = runs.find(r => r.text === 'Hello')!;
    const wider = (await makeContentEdit(hello.edit!, 'p', 'World'))!;
    expect(wider.replacementAdvance).toBeGreaterThan(wider.visibleAdvance!);
    expect(wider.replacementAdvance).toBeLessThan(wider.originalAdvance);
    const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
    const result = getDocument({ data: output, useSystemFonts: true });
    const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
    expect(text).toContain('250'); expect(text).not.toContain('100');
    await result.destroy(); await task.destroy();
  });

});

it('requires confirmation for signed sources and drops obsolete stream objects on export', async () => {
  const pdf = await PDFDocument.create(); const page = pdf.addPage([300, 300]);
  const font = await pdf.embedFont(StandardFonts.Helvetica); page.drawText('X', { font });
  const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict), key = fonts.keys()[0].decodeText();
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.stream(`BT /${key} 16 Tf 1 0 0 1 40 200 Tm (SecretOldText) Tj ET`)));
  pdf.catalog.set(PDFName.of('AcroForm'), pdf.context.obj({ SigFlags: 1, Fields: [] }));
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'signed.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
  expect((await findExistingRuns(source, 0, 0, false))[0].reason).toBe('signed');
  const run = (await findExistingRuns(source, 0, 0, false, true))[0];
  const edit = (await makeContentEdit(run.edit!, 'p', 'NewText'))!;
  const { applyContentEdits } = await import('./existingText');
  expect(() => applyContentEdits(page, [edit])).toThrow();
  await expect(buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] })).rejects.toThrow();
  edit.signedConfirmed = true;
  const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  expect(Buffer.from(output).includes(Buffer.from('SecretOldText'))).toBe(false);
  const result = getDocument({ data: output, useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('NewText'); expect(text).not.toContain('SecretOldText');
  await result.destroy(); await task.destroy();
});

it('validates signatures against the edited source, not unrelated copied sources', async () => {
  const unsigned = await PDFDocument.create(); unsigned.addPage([300, 300]).drawText('Hello', { x: 40, y: 200 });
  const signed = await PDFDocument.create(); const signedPage = signed.addPage([300, 300]);
  const widget = signed.context.register(signed.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [10, 10, 100, 40], T: 'Signature' }));
  signedPage.node.set(PDFName.of('Annots'), signed.context.obj([widget]));
  signed.catalog.set(PDFName.of('AcroForm'), signed.context.obj({ Fields: [widget] }));
  const a = await unsigned.save(), b = await signed.save();
  const at = getDocument({ data: a.slice(), useSystemFonts: true }), bt = getDocument({ data: b.slice(), useSystemFonts: true });
  const source = (id: string, bytes: Uint8Array, pdf: Source['pdf']): Source => ({ id, name: id, bytes, pdf, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] });
  const sa = source('a', a, await at.promise), sb = source('b', b, await bt.promise);
  const run = (await findExistingRuns(sa, 0, 0, false))[0];
  const edit = (await makeContentEdit(run.edit!, 'a-page', 'World'))!;
  const output = await buildPdf({ pages: [{ id: 'a-page', src: 'a', index: 0, rot: 0 }, { id: 'b-page', src: 'b', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['a', sa], ['b', sb]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output, useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('World'); expect(text).not.toContain('Hello');
  await result.destroy(); await at.destroy(); await bt.destroy();
});

it('discards obsolete bytes from a real incremental revision', async () => {
  const content = (text: string) => `BT /F1 16 Tf 1 0 0 1 40 200 Tm (${text}) Tj ET`;
  const stream = (text: string) => { const body = content(text); return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`; };
  let data = '%PDF-1.4\n'; const offsets = [0];
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', stream('ObsoleteSecret')];
  objects.forEach((object, i) => { offsets.push(data.length); data += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const previous = data.length;
  data += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${previous}\n%%EOF\n`;
  const updated = data.length; data += `5 0 obj\n${stream('Hello')}\nendobj\n`;
  const xref = data.length; data += `xref\n5 1\n${String(updated).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R /Prev ${previous} >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = Uint8Array.from(Buffer.from(data, 'latin1'));
  expect(data).toContain('/Prev'); expect(data).toContain('ObsoleteSecret');
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'incremental.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
  const run = (await findExistingRuns(source, 0, 0, false))[0];
  const edit = (await makeContentEdit(run.edit!, 'p', 'World'))!;
  const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  expect(Buffer.from(output).includes(Buffer.from('ObsoleteSecret'))).toBe(false);
  expect(Buffer.from(output).includes(Buffer.from('Hello'))).toBe(false);
  const result = getDocument({ data: output, useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('World'); expect(text).not.toContain('Hello'); expect(text).not.toContain('ObsoleteSecret');
  await result.destroy(); await task.destroy();
});


it.each([
  ['escaped literal', 'BT /F1 16 Tf 1 0 0 1 40 200 Tm (Old\\050Text\\051) Tj ET', 'Old(Text)'],
  ['hexadecimal', 'BT /F1 16 Tf 1 0 0 1 40 200 Tm <4F6C6454657874> Tj ET', 'OldText'],
  ['kerning array', 'BT /F1 16 Tf 1 0 0 1 40 200 Tm [(Old) -500 (Text)] TJ ET', 'Old Text'],
])('edits and reloads %s across compressed streams', async (_label, content, original) => {
  const pdf = await PDFDocument.create(), page = pdf.addPage([300, 300]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.node.set(PDFName.of('Resources'), pdf.context.obj({ Font: { F1: font.ref } }));
  const split = content.indexOf('1 0 0 1');
  page.node.set(PDFName.of('Contents'), pdf.context.obj([pdf.context.register(pdf.context.flateStream(content.slice(0, split))), pdf.context.register(pdf.context.flateStream(content.slice(split)))]));
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'streams.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
  const run = (await findExistingRuns(source, 0, 0, false)).find(r => r.text === original);
  expect(run?.edit).toBeDefined();
  const edit = (await makeContentEdit(run!.edit!, 'p', 'NewText'))!;
  const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output, useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('NewText'); expect(text).not.toContain(original);
  await result.destroy(); await task.destroy();
});


it('copies a shared Form for only the selected invocation and page', async () => {
  const original = await PDFDocument.create(); original.addPage([200, 200]).drawText('Shared text', { x: 20, y: 100 });
  const pdf = await PDFDocument.create(); const [form] = await pdf.embedPdf(await original.save());
  const first = pdf.addPage([400, 400]), second = pdf.addPage([400, 400]);
  first.drawPage(form, { x: 0, y: 0 }); first.drawPage(form, { x: 180, y: 0 }); second.drawPage(form);
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'forms.pdf', bytes, pdf: await task.promise, color: '', pages: [0, 1].map(() => ({ view: [0, 0, 400, 400], rotate: 0 })) };
  const runs = (await findExistingRuns(source, 0, 0, false)).filter(r => r.text === 'Shared text');
  expect(runs).toHaveLength(2); expect(runs.every(r => r.edit?.formPath?.length)).toBe(true);
  const edit = (await makeContentEdit(runs[0].edit!, 'p1', 'Changed text'))!;
  const output = await buildPdf({ pages: [{ id: 'p1', src: 's', index: 0, rot: 0 }, { id: 'p2', src: 's', index: 1, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output, useSystemFonts: true }), loaded = await result.promise;
  const text = async (i: number) => (await (await loaded.getPage(i)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(await text(1)).toContain('Changed text'); expect(await text(1)).toContain('Shared text');
  expect(await text(2)).toContain('Shared text'); expect(await text(2)).not.toContain('Changed text');
  await result.destroy(); await task.destroy();
});


it('edits a nested Form without modifying another page', async () => {
  const inner = await PDFDocument.create(); inner.addPage([200, 200]).drawText('Nested', { x: 20, y: 100 });
  const middle = await PDFDocument.create(); const [innerForm] = await middle.embedPdf(await inner.save()); middle.addPage([200, 200]).drawPage(innerForm);
  const pdf = await PDFDocument.create(); const [outerForm] = await pdf.embedPdf(await middle.save());
  pdf.addPage([300, 300]).drawPage(outerForm); pdf.addPage([300, 300]).drawPage(outerForm);
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'nested.pdf', bytes, pdf: await task.promise, color: '', pages: [0, 1].map(() => ({ view: [0, 0, 300, 300], rotate: 0 })) };
  const run = (await findExistingRuns(source, 0, 0, false)).find(r => r.text === 'Nested')!;
  expect(run.edit?.formPath).toHaveLength(2);
  const edit = (await makeContentEdit(run.edit!, 'p1', 'Changed'))!;
  const output = await buildPdf({ pages: [{ id: 'p1', src: 's', index: 0, rot: 0 }, { id: 'p2', src: 's', index: 1, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output, useSystemFonts: true }), loaded = await result.promise;
  const text = async (i: number) => (await (await loaded.getPage(i)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(await text(1)).toContain('Changed'); expect(await text(1)).not.toContain('Nested');
  expect(await text(2)).toContain('Nested'); expect(await text(2)).not.toContain('Changed');
  await result.destroy(); await task.destroy();
});

it('edits one of repeated runs inside six nested Forms without changing another occurrence or page', async () => {
  let current = await PDFDocument.create();
  const inner = current.addPage([300, 300]);
  inner.drawText('Repeated', { x: 20, y: 200 });
  inner.drawText('Repeated', { x: 20, y: 100 });
  for (let i = 0; i < 6; i++) {
    const next = await PDFDocument.create();
    const [form] = await next.embedPdf(await current.save());
    next.addPage([300, 300]).drawPage(form);
    current = next;
  }
  const outer = await PDFDocument.create();
  const [shared] = await outer.embedPdf(await current.save());
  outer.addPage([300, 300]).drawPage(shared);
  outer.addPage([300, 300]).drawPage(shared);
  current = outer;
  const bytes = await current.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'deep.pdf', bytes, pdf: await task.promise, color: '', pages: [0, 1].map(() => ({ view: [0, 0, 300, 300], rotate: 0 })) };
  const runs = (await findExistingRuns(source, 0, 0, false)).filter(r => r.text === 'Repeated');
  expect(runs).toHaveLength(2);
  expect(runs.every(r => r.edit?.formPath?.length === 7)).toBe(true);
  const edit = (await makeContentEdit(runs[1].edit!, 'p1', 'Changed'))!;
  const output = await buildPdf({ pages: [{ id: 'p1', src: 's', index: 0, rot: 0 }, { id: 'p2', src: 's', index: 1, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output, useSystemFonts: true }), loaded = await result.promise;
  const text = async (i: number) => (await (await loaded.getPage(i)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(await text(1)).toContain('Repeated'); expect(await text(1)).toContain('Changed');
  expect((await text(2)).match(/Repeated/g)).toHaveLength(2); expect(await text(2)).not.toContain('Changed');
  await result.destroy(); await task.destroy();
});


it('removes all unused aliases of an original Form stream from a fresh export', async () => {
  const pdf = await PDFDocument.create(), page = pdf.addPage([300, 300]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const form = pdf.context.stream('BT /F1 16 Tf 1 0 0 1 40 200 Tm (PrivateOriginal) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300], Resources: { Font: { F1: font.ref } } });
  const formRef = pdf.context.register(form);
  page.node.set(PDFName.of('Resources'), pdf.context.obj({ XObject: { Original: formRef, UnusedAlias: formRef } }));
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream('/Original Do')));
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'form.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
  const run = (await findExistingRuns(source, 0, 0, false)).find(r => r.text === 'PrivateOriginal')!;
  expect(run.edit).toBeDefined();
  const edit = (await makeContentEdit(run.edit!, 'p', 'Replacement'))!;
  const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  expect(Buffer.from(output).includes(Buffer.from('PrivateOriginal'))).toBe(false);
  const saved = await PDFDocument.load(output), objects = saved.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
  expect(objects.has(PDFName.of('Original'))).toBe(false);
  expect(objects.has(PDFName.of('UnusedAlias'))).toBe(false);
  const result = getDocument({ data: output.slice(), useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('Replacement'); expect(text).not.toContain('PrivateOriginal');
  await result.destroy(); await task.destroy();
});

it('retains an alias that still invokes the original Form', async () => {
  const pdf = await PDFDocument.create(), page = pdf.addPage([400, 300]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const form = pdf.context.register(pdf.context.stream('BT /F1 16 Tf 1 0 0 1 20 100 Tm (PrivateOriginal) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { Font: { F1: font.ref } } }));
  page.node.set(PDFName.of('Resources'), pdf.context.obj({ XObject: { Original: form, UsedAlias: form } }));
  page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream('/Original Do q 1 0 0 1 200 0 cm /UsedAlias Do Q')));
  const bytes = await pdf.save(), task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const source: Source = { id: 's', name: 'alias.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 400, 300], rotate: 0 }] };
  const runs = (await findExistingRuns(source, 0, 0, false)).filter(r => r.text === 'PrivateOriginal');
  expect(runs).toHaveLength(2); expect(runs[0].edit).toBeDefined();
  const edit = (await makeContentEdit(runs[0].edit!, 'p', 'Replacement'))!;
  const output = await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [], contentEdits: [edit] }, null, new Map([['s', source]]), { mode: 'vector', sigs: [] });
  const result = getDocument({ data: output.slice(), useSystemFonts: true });
  const text = (await (await (await result.promise).getPage(1)).getTextContent()).items.flatMap(x => 'str' in x ? [x.str] : []).join(' ');
  expect(text).toContain('Replacement'); expect(text).toContain('PrivateOriginal');
  await result.destroy(); await task.destroy();
});
