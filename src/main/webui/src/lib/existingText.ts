import { AppError } from './errors';
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, type PDFPage } from 'pdf-lib';
import { fillAndFlattenDoc } from './forms';
import type { FormValue } from './types';
import { decodePageContent } from './contentStreams';
import { encodeSafeReplacement, hasSignatureDictionary, resolveSafeFont, type SafeFont } from './contentSafety';
import { replaceStringOperand, replaceStringPreservingAdvance, textShowOperations, tokenizeContent } from './contentText';
import type { ContentEdit, Source } from './types';

export interface ExistingRun { text: string; x: number; y: number; width: number; height: number; edit?: Omit<ContentEdit, 'pageId' | 'text' | 'bytes' | 'replacementAdvance'>; reason?: 'signed' | 'sensitive' | 'unsupported' | 'shared' }

/** Axis-aligned display bounds of the rotated text rectangle. */
export function textBounds(item: { transform: number[]; width: number; height: number }, viewport: { convertToViewportPoint(x: number, y: number): number[] }): Pick<ExistingRun, 'x' | 'y' | 'width' | 'height'> {
  const [a, b, c, d, x, y] = item.transform;
  const h = Math.hypot(a, b), v = Math.hypot(c, d);
  const dx = h ? a / h * item.width : 0, dy = h ? b / h * item.width : 0;
  const ux = v ? c / v * item.height : 0, uy = v ? d / v * item.height : item.height;
  const points = [[x,y], [x+dx,y+dy], [x+ux,y+uy], [x+dx+ux,y+dy+uy]].map(([px,py]) => viewport.convertToViewportPoint(px,py));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(1, Math.max(...xs)-Math.min(...xs)), height: Math.max(1, Math.max(...ys)-Math.min(...ys)) };
}

/** Identify individual invocations so repeated Forms can be edited independently. */
function invocations(content: Uint8Array) {
  const tokens = tokenizeContent(content);
  return tokens.flatMap((token, i) => token.value === 'Do' && tokens[i - 1]?.kind === 'name'
    ? [{ name: tokens[i - 1], operator: token }] : []);
}

function spliceBytes(content: Uint8Array, start: number, end: number, value: string) {
  const replacement = Uint8Array.from(value, c => c.charCodeAt(0));
  const out = new Uint8Array(content.length - end + start + replacement.length);
  out.set(content.subarray(0, start)); out.set(replacement, start); out.set(content.subarray(end), start + replacement.length);
  return out;
}

async function formRuns(source: Source, index: number, content: Uint8Array, ancestors: Set<string>): Promise<ExistingRun[]> {
  const calls = invocations(content), result: ExistingRun[] = [];
  for (let callIndex = 0; callIndex < calls.length; callIndex++) {
    const pdf = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
    const page = pdf.getPage(index), resources = page.node.Resources();
    const objects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    const ref = objects?.get(PDFName.of(calls[callIndex].name.value!));
    // Form streams are indirect objects. Reject a cyclic invocation rather than
    // recursing indefinitely; siblings may still invoke the same object.
    if (!(ref instanceof PDFRef) || ancestors.has(ref.toString())) continue;
    const form = objects?.lookup(PDFName.of(calls[callIndex].name.value!));
    if (!(form instanceof PDFRawStream) || form.dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Form')) continue;
    const formResources = form.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? resources;
    if (!formResources) continue;
    let formContent: Uint8Array;
    try { formContent = decodePDFRawStream(form).decode(); } catch { continue; }
    // Isolate one invocation while keeping its page graphics transforms intact.
    let isolated = content;
    const removals = calls.flatMap((c, i) => i === callIndex ? [] : [{ start: c.name.start, end: c.operator.end }]);
    for (const op of textShowOperations(content)) for (const token of op.operands) if (token.bytes) removals.push({ start: token.start, end: token.end });
    for (const r of removals.sort((a, b) => b.start - a.start)) isolated = spliceBytes(isolated, r.start, r.end, r.end - r.start > 0 && content[r.start] === 47 ? 'q Q' : '()');
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(isolated)));
    const { pdfjs, sharedWorker } = await import('./pdfjs');
    const isolatedTask = pdfjs.getDocument({ data: await pdf.save(), worker: sharedWorker, verbosity: 0, useSystemFonts: true });
    let painted: { str: string; transform: number[] }[];
    try {
      painted = (await (await (await isolatedTask.promise).getPage(index + 1)).getTextContent()).items.filter((x): x is typeof x & { str: string; transform: number[] } => 'str' in x && !!x.str.trim());
    } finally { await isolatedTask.destroy(); }
    page.node.set(PDFName.of('Resources'), formResources);
    page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(formContent)));
    const bytes = await pdf.save();
    const localTask = pdfjs.getDocument({ data: bytes.slice(), worker: sharedWorker, verbosity: 0, useSystemFonts: true });
    try {
      const localSource = { ...source, bytes, pdf: await localTask.promise };
      const local = await findExistingRuns(localSource, index, 0, false, true, new Set([...ancestors, ref.toString()]));
      for (const run of local) {
        const matches = painted.filter(item => item.str === run.text);
        const localMatches = local.filter(item => item.text === run.text);
        // PDF.js emits items in content order, both in the isolated invocation
        // and in local coordinates. Require a one-to-one, distinct mapping.
        if (!run.edit || matches.length !== localMatches.length || matches.some((item, i) => matches.some((other, j) => i !== j && Math.hypot(item.transform[4] - other.transform[4], item.transform[5] - other.transform[5]) <= 1))) continue;
        const match = matches[localMatches.indexOf(run)];
        result.push({ ...run, x: match.transform[4], y: match.transform[5], edit: { ...run.edit, formPath: [calls[callIndex].name.start, ...(run.edit.formPath ?? [])] } });
      }
    } finally { await localTask.destroy(); }
  }
  return result;
}

/** Match a PDF.js item to a unique sequence of page-stream show operations. */
export async function findExistingRuns(source: Source, index: number, rotation: number, sensitive: boolean, signedConfirmed = false, ancestors = new Set<string>()): Promise<ExistingRun[]> {
  if (sensitive || !source.pdf) return [];
  const jsPage = await source.pdf.getPage(index + 1);
  const viewport = jsPage.getViewport({ scale: 1, rotation });
  const items = (await jsPage.getTextContent()).items.filter((x): x is typeof x & { str: string; transform: number[]; width: number; height: number } => 'str' in x && !!x.str.trim());
  const pdf = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
  const page = pdf.getPage(index);
  let reason: ExistingRun['reason'] = hasSignatureDictionary(page) && !signedConfirmed ? 'signed' : undefined;
  let content: Uint8Array = new Uint8Array();
  try { content = decodePageContent(page); } catch { reason ??= 'unsupported'; }
  const fonts = new Map<string, SafeFont>();
  let ops: ReturnType<typeof textShowOperations> = [];
  try {
    const initial = textShowOperations(content);
    for (const f of new Set(initial.flatMap(o => o.font ? [o.font] : []))) {
      const resolved = resolveSafeFont(page, f);
      if (resolved) fonts.set(f, resolved);
    }
    ops = textShowOperations(content, (font, code) => fonts.get(font)?.widths[code] || undefined);
  } catch { reason ??= 'unsupported'; }
  let forms: ExistingRun[] = [];
  if (!reason) try { forms = await formRuns(source, index, content, ancestors); } catch { /* Unsupported forms remain uneditable. */ }
  const candidates = ops.map((op, i) => {
    const tokens = op.operands.filter(t => t.bytes);
    const f = op.font && fonts.get(op.font), token = tokens[0];
    if (!f || op.renderingMode >= 4 || !op.positionKnown || !token || !op.fontSize) return undefined;
    const allBytes = tokens.flatMap(t => t.bytes!);
    const text = allBytes.map(b => f.chars[b]).join('');
    // PDF.js may infer spaces at negative TJ adjustments. Accept only those
    // boundaries, and only when the resulting text matches the extracted item.
    const parts = op.operands.reduce<{ text: string; gap: boolean }[]>((out, t) => {
      if (t.bytes) out.push({ text: t.bytes.map(b => f.chars[b]).join(''), gap: false });
      else if (op.operator === 'TJ' && t.kind === 'word' && Number(t.value) < 0 && out.length) out[out.length - 1].gap = true;
      return out;
    }, []);
    if (!text || allBytes.some(b => !f.chars[b])) return undefined;
    const leading = op.operator === 'TJ' ? op.operands.slice(0, op.operands.indexOf(token)).filter(t => t.kind === 'word').reduce((sum, t) => sum + Number(t.value), 0) : 0;
    const lastToken = tokens[tokens.length - 1];
    const trailing = op.operator === 'TJ' ? op.operands.slice(op.operands.indexOf(lastToken) + 1).filter(t => t.kind === 'word').reduce((sum, t) => sum + Number(t.value), 0) : 0;
    const shift = -leading * op.fontSize / 1000 * op.horizontalScale / 100;
    const m = op.textMatrix, c = op.ctm, tx = m[4] + m[0] * shift, ty = m[5] + m[1] * shift;
    const x = c[0]*tx+c[2]*ty+c[4], y = c[1]*tx+c[3]*ty+c[5];
    const width = allBytes.reduce((sum, b) => sum + (f.widths[b] || NaN), 0);
    const kern = op.operator === 'TJ' ? op.operands.filter(t => t.kind === 'word').reduce((sum, t) => sum + Number(t.value), 0) : 0;
    const advance = width - kern + (op.charSpacing * allBytes.length + op.wordSpacing * allBytes.filter(b => b === 32).length) * 1000 / op.fontSize;
    if (!Number.isFinite(advance) || advance <= 0) return undefined;
    return { i, op, token, f, advance, visibleAdvance: advance + leading + trailing, allBytes, text, parts, x, y };
  });
  const used = new Set<number>();
  return items.flatMap(item => {
    const fallback: ExistingRun = { text: item.str, ...textBounds(item, viewport), reason };
    if (reason) return [fallback];
    if (items.filter(other => other.str === item.str && Math.hypot(other.transform[4]-item.transform[4], other.transform[5]-item.transform[5]) <= 1).length !== 1) { fallback.reason = 'unsupported'; return [fallback]; }
    const formMatches = forms.filter(f => f.text === item.str && Math.hypot(f.x-item.transform[4], f.y-item.transform[5]) <= 1);
    if (formMatches.length === 1) return [{ ...fallback, edit: formMatches[0].edit }];
    if (formMatches.length > 1) { fallback.reason = 'unsupported'; return [fallback]; }
    const matches = candidates.flatMap((first, i) => {
      if (!first || used.has(i) || Math.hypot(first.x-item.transform[4], first.y-item.transform[5]) > 1) return [];
      const group = [first];
      let text = first.text;
      if (first.parts.length > 1) {
        let position = 0, matched = '';
        for (const part of first.parts) {
          if (!item.str.startsWith(part.text, position)) { matched = ''; break; }
          matched += part.text; position += part.text.length;
          if (part.gap && item.str[position] === ' ') { matched += ' '; position++; }
        }
        if (matched) text = matched;
      }
      for (let j = i + 1; text.length < item.str.length && j < candidates.length; j++) {
        const next = candidates[j], prev = group[group.length - 1];
        if (!next || used.has(j) || prev.op.font !== next.op.font || prev.op.fontSize !== next.op.fontSize || prev.op.horizontalScale !== next.op.horizontalScale || !item.str.startsWith(text + next.text)) break;
        const m = prev.op.textMatrix, c = prev.op.ctm;
        const distance = prev.advance * prev.op.fontSize! / 1000 * prev.op.horizontalScale / 100;
        const dx = (c[0]*m[0]+c[2]*m[1])*distance, dy = (c[1]*m[0]+c[3]*m[1])*distance;
        if (Math.hypot(prev.x + dx - next.x, prev.y + dy - next.y) > 1) break;
        group.push(next); text += next.text;
      }
      return text === item.str ? [{ group, text }] : [];
    });
    if (matches.length !== 1) { fallback.reason = 'unsupported'; return [fallback]; }
    const { group, text: matchedText } = matches[0], total = group.reduce((n, c) => n + c.advance, 0);
    return group.map(c => {
      used.add(c.i);
      const transform = [...item.transform]; transform[4] = c.x; transform[5] = c.y;
      const bounds = textBounds({ ...item, transform, width: item.width * c.advance / total }, viewport);
      const displayText = group.length === 1 ? matchedText : c.text;
      return { text: displayText, ...bounds, edit: { originalText: displayText, start: c.token.start, original: c.allBytes, font: c.f.name, fontChars: c.f.chars, fontWidths: c.f.widths, originalAdvance: c.advance, visibleAdvance: c.visibleAdvance, charSpacing: c.op.charSpacing, wordSpacing: c.op.wordSpacing, fontSize: c.op.fontSize!, originalWidth: bounds.width } };
    });
  });
}

export async function makeContentEdit(base: NonNullable<ExistingRun['edit']>, pageId: string, text: string): Promise<ContentEdit | undefined> {
  const replacement = base.fontChars && base.fontWidths ? encodeSafeReplacement({ chars: base.fontChars, widths: base.fontWidths }, text) : undefined;
  if (!replacement) return undefined;
  const replacementAdvance = replacement.width + (base.charSpacing * replacement.bytes.length + base.wordSpacing * Array.from(replacement.bytes).filter(b => b === 32).length) * 1000 / base.fontSize;
  return { ...base, pageId, text, bytes: Array.from(replacement.bytes), replacementAdvance };
}

/** Apply from the end to preserve original byte offsets. Reject stale or unsafe edits. */
export function applyContentEdits(page: PDFPage, edits: ContentEdit[], signatureChecked = false): void {
  if (!edits.length) return;
  if (!signatureChecked && hasSignatureDictionary(page) && edits.some(edit => !edit.signedConfirmed)) throw new Error('Signed PDF');
  let content = decodePageContent(page);
  const grouped = new Map<number, ContentEdit[]>();
  for (const edit of edits) if (edit.formPath?.length) {
    const [call, ...path] = edit.formPath;
    grouped.set(call, [...(grouped.get(call) ?? []), { ...edit, formPath: path }]);
  }
  const shifts: { position: number; delta: number }[] = [];
  if (grouped.size) {
    const originalResources = page.node.Resources();
    const originalObjects = originalResources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!originalResources || !originalObjects) throw new Error('Missing Form resources');
    const resources = originalResources.clone(page.doc.context), objects = originalObjects.clone(page.doc.context);
    resources.set(PDFName.of('XObject'), objects);
    const calls = invocations(content);
    for (const [callIndex, formEdits] of [...grouped].sort((a, b) => b[0] - a[0])) {
      const call = calls.find(c => c.name.start === callIndex);
      if (!call) throw new Error('Stale Form invocation');
      const form = originalObjects.lookup(PDFName.of(call.name.value!));
      if (!(form instanceof PDFRawStream) || form.dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Form')) throw new Error('Stale Form');
      const savedContents = page.node.get(PDFName.of('Contents'));
      const savedResources = page.node.get(PDFName.of('Resources'));
      const formResources = form.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? originalResources;
      page.node.set(PDFName.of('Resources'), formResources);
      page.node.set(PDFName.of('Contents'), page.doc.context.register(page.doc.context.flateStream(decodePDFRawStream(form).decode())));
      let edited: Uint8Array, editedResources: PDFDict;
      try { applyContentEdits(page, formEdits, true); edited = decodePageContent(page); editedResources = page.node.Resources()!; }
      finally { if (savedContents) page.node.set(PDFName.of('Contents'), savedContents); else page.node.delete(PDFName.of('Contents')); if (savedResources) page.node.set(PDFName.of('Resources'), savedResources); else page.node.delete(PDFName.of('Resources')); }
      const stream = page.doc.context.flateStream(edited);
      for (const key of form.dict.keys()) if (!['Length', 'Filter', 'DecodeParms', 'Resources'].includes(key.decodeText())) stream.dict.set(key, form.dict.get(key)!);
      stream.dict.set(PDFName.of('Resources'), editedResources);
      let newName = `EditedForm${callIndex}`;
      while (objects.has(PDFName.of(newName))) newName += '_';
      objects.set(PDFName.of(newName), page.doc.context.register(stream));
      shifts.push({ position: call.name.start, delta: newName.length + 1 - (call.name.end - call.name.start) });
      content = spliceBytes(content, call.name.start, call.name.end, `/${newName}`);
    }
    // Discard replaced names when no remaining invocation or resource-less
    // nested Form can reach them. This keeps obsolete streams out of a fresh save.
    const remaining = new Set(invocations(content).map(c => c.name.value));
    const replacedForms = new Set([...grouped.keys()].map(callIndex => {
      const name = calls.find(c => c.name.start === callIndex)?.name.value;
      return name ? originalObjects.lookup(PDFName.of(name)) : undefined;
    }));
    for (const key of objects.keys()) {
      const oldName = key.decodeText();
      if (!replacedForms.has(objects.lookup(key)) || remaining.has(oldName)) continue;
      const inheritedUse = objects.keys().some(key => {
        const object = objects.lookup(key);
        if (!(object instanceof PDFRawStream) || object.dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Form') || object.dict.has(PDFName.of('Resources'))) return false;
        try { return invocations(decodePDFRawStream(object).decode()).some(c => c.name.value === oldName); } catch { return true; }
      });
      if (!inheritedUse) objects.delete(key);
    }
    page.node.set(PDFName.of('Resources'), resources);
  }
  for (const edit of edits.filter(e => !e.formPath?.length).sort((a, b) => b.start - a.start)) {
    const start = edit.start + shifts.filter(s => s.position < edit.start).reduce((n, s) => n + s.delta, 0);
    const op = textShowOperations(content).find(o => o.operands.some(t => t.start === start));
    const token = op?.operands.find(t => t.start === start);
    if (!op || op.renderingMode >= 4 || !token?.bytes || op.operands.flatMap(t => t.bytes ?? []).join(',') !== edit.original.join(',') || resolveSafeFont(page, op.font ?? '')?.name !== edit.font) throw new Error('Stale text edit');
    const font = resolveSafeFont(page, op.font ?? '');
    const replacement = font && encodeSafeReplacement(font, edit.text);
    const advance = replacement && replacement.width + (op.charSpacing * replacement.bytes.length + op.wordSpacing * Array.from(replacement.bytes).filter(b => b === 32).length) * 1000 / (op.fontSize || 1);
    if (!replacement) throw new AppError(t => t.existingText.missing);
    if (Array.from(replacement.bytes).join(',') !== edit.bytes.join(',') || Math.abs(advance! - edit.replacementAdvance) > 0.001) throw new Error('Invalid replacement');
    content = replaceStringPreservingAdvance(content, op, token, replacement.bytes, edit.originalAdvance, edit.replacementAdvance, true);
  }
  page.node.set(PDFName.of('Contents'), page.doc.context.register(page.doc.context.flateStream(content)));
}

/** Open a private edited copy for rendering; source bytes and pdf.js documents stay unchanged. */
export async function editedSource(source: Source, index: number, edits: ContentEdit[], formValues?: Record<string, FormValue>) {
  const pdf = await PDFDocument.load(source.bytes, { ignoreEncryption: true });
  applyContentEdits(pdf.getPage(index), edits);
  if (source.fields?.some(fields => fields.length)) fillAndFlattenDoc(pdf, formValues);
  const { pdfjs, sharedWorker } = await import('./pdfjs');
  const task = pdfjs.getDocument({ data: await pdf.save(), worker: sharedWorker, verbosity: 0 });
  try { return { source: { ...source, pdf: await task.promise }, release: () => { void task.destroy(); } }; }
  catch (error) { void task.destroy(); throw error; }
}
