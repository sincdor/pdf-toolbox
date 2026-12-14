import { buildPdf } from './build';
import { compressPdf } from './compress';
import { defaultProtection, protectPdf } from './encryption';
import { AppError } from './errors';
import { loadSourceFromFile, type HeifOptions } from './sources';
import { emptyDoc, patchPageNumbers, patchWatermark, uid } from './workspace';
import type { Doc, Source, Sources } from './types';
import type { BatchProcessor } from './batchExecutor';
import { isBatchRecipe, type RecipeOperation } from './recipes';
import type { FormWarning } from './forms';

export type BatchFile = { name: string; bytes: Uint8Array };
export type BatchWarning = { kind: 'compression' } | FormWarning;
type State = { operations: RecipeOperation[]; stage: number; file: File; source: Source; sources: Sources; doc: Doc; name: string; split: number; compress?: 'light' | 'balanced' | 'strong'; protect: boolean; mode: 'vector' | 'scan'; warnings: BatchWarning[] };
export function batchName(pattern: string, original: string, index: number): string {
  const base = original.replace(/\.[^.]+$/, '') || 'document';
  return (pattern.replaceAll('{name}', base).replaceAll('{n}', String(index)).replace(/[\\/\x00-\x1f]/g, '_').replace(/\.pdf$/i, '').trim() || 'document') + '.pdf';
}
export function pageGroups<T>(pages: T[], size: number): T[][] {
  const groups: T[][] = []; for (let i = 0; i < pages.length; i += size) groups.push(pages.slice(i, i + size)); return groups;
}
export function makeBatchProcessor(options: { heif?: (file: File, signal: AbortSignal) => HeifOptions; lang: 'pt' | 'en'; password: string; operationCount: number; review: (state: { file: File; doc: Doc; sources: Sources }, threshold: number, signal: AbortSignal) => Promise<Set<string>>; progress: (stage: number, total: number) => void; index: (file: File) => number }): BatchProcessor<File, State, BatchFile[], BatchWarning> {
  return {
    async open(file, signal) {
      const source = await loadSourceFromFile(file, undefined, { signal, ...options.heif?.(file, signal) }); if (signal.aborted) { await source.destroy?.(); signal.throwIfAborted(); }
      const sources: Sources = new Map([[source.id, source]]);
      options.progress(1, options.operationCount + 2);
      return { operations: [], stage: 1, file, source, sources, doc: { ...emptyDoc, pages: source.pages.map((_, index) => ({ id: uid(), src: source.id, index, rot: 0 })) }, name: batchName('{name}', file.name, 1), split: 100000, protect: false, mode: source.encrypted ? 'scan' : 'vector', warnings: [] };
    },
    async apply(s, op, signal) {
      if (!isBatchRecipe({ version: 1, name: 'batch', operations: [...s.operations, op] })) throw new AppError(t => t.batch.invalid);
      s.operations.push(op);
      switch (op.id) {
        case 'rotate': s.doc = { ...s.doc, pages: s.doc.pages.map(p => ({ ...p, rot: (p.rot + op.params.degrees) % 360 })) }; break;
        case 'removeBlank': { const ids = await options.review(s, op.params.threshold, signal); signal.throwIfAborted(); s.doc = { ...s.doc, pages: s.doc.pages.filter(p => !ids.has(p.id)) }; break; }
        case 'compress': s.compress = op.params.level; break;
        case 'rename': s.name = batchName(op.params.pattern, s.file.name, options.index(s.file) + 1); break;
        case 'split': s.split = op.params.pagesPerFile; break;
        case 'protect': s.protect = true; break;
        case 'pageNumbers': s.doc = patchPageNumbers(s.doc, { enabled: true, startAt: op.params.startAt }); break;
        case 'watermark': s.doc = patchWatermark(s.doc, { enabled: true, ...op.params }); break;
        case 'export': s.mode = op.params.mode; break;
        default: throw new AppError(t => t.batch.unsupported);
      }
      options.progress(++s.stage, options.operationCount + 2);
      return s;
    },
    async finish(s, signal) {
      if (!s.doc.pages.length) throw new AppError(t => t.errors.noPages);
      const groups = pageGroups(s.doc.pages, s.split), output: BatchFile[] = [];
      for (const [index, pages] of groups.entries()) {
        signal.throwIfAborted();
        const report = (fraction: number) => options.progress(s.stage + (index + fraction) / groups.length, options.operationCount + 2);
        report(0);
        const formWarnings: FormWarning[] = [];
        const numberIndex = s.operations.findIndex(op => op.id === 'pageNumbers');
        const splitIndex = s.operations.findIndex(op => op.id === 'split');
        const numbers = s.doc.decorations?.pageNumbers;
        const doc = numbers && numberIndex >= 0 && splitIndex > numberIndex
          ? patchPageNumbers(s.doc, { startAt: numbers.startAt + index * s.split }) : s.doc;
        let bytes = await buildPdf(doc, pages.map(p => p.id), s.sources, { mode: s.mode, sigs: [], warnings: formWarnings, lang: options.lang, signal });
        for (const warning of formWarnings) if (!s.warnings.some(w => w.kind === warning.kind && 'field' in w && w.field === warning.field)) s.warnings.push(warning);
        report(0.25);
        if (s.compress) { const result = await compressPdf(bytes, s.compress, undefined, (done, total) => report(0.25 + 0.5 * (total ? done / total : 1)), signal); bytes = result.bytes; if (result.keptOriginal) s.warnings.push({ kind: 'compression' }); }
        if (s.protect) bytes = await protectPdf(bytes, { ...defaultProtection(), enabled: true, password: options.password, confirm: options.password });
        signal.throwIfAborted(); report(1); output.push({ name: groups.length > 1 ? s.name.replace(/\.pdf$/i, `_${index + 1}.pdf`) : s.name, bytes });
      }
      return { output, warnings: s.warnings };
    },
    async release(s) { await s.source.destroy?.(); }
  };
}
