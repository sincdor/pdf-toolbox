import { describe, expect, it } from 'vitest';
import { exportDocumentKey, exportNameForPolicy, exportNameKey, exportScope } from './exportState';
import type { PageRef } from './types';

const pages = [{ id: 'a', src: 'one' }, { id: 'b', src: 'two' }] as PageRef[];
describe('export state', () => {
  it('falls back when a selection contains no current pages', () => {
    expect(exportScope('selection', pages, new Set(['gone']))).toBe('all');
    expect(exportScope('selection', pages, new Set(['b']))).toBe('selection');
  });
  it('changes the filename policy key when redactions are added or removed', () => {
    expect(exportNameKey(pages, false)).not.toBe(exportNameKey(pages, true));
    expect(exportNameKey(pages, true)).toBe(exportNameKey([...pages].reverse(), true));
    const before = exportNameKey(pages, false), after = exportNameKey(pages, true);
    expect(exportNameForPolicy('Alice_123456789_edited.pdf', 'redacted.pdf', before, after)).toBe('redacted.pdf');
    expect(exportNameForPolicy('my-choice.pdf', 'redacted.pdf', after, after)).toBe('my-choice.pdf');
  });
  it('keeps the document identity stable when pages are reordered', () => {
    expect(exportDocumentKey(pages)).toBe(exportDocumentKey([...pages].reverse()));
    expect(exportDocumentKey(pages)).not.toBe(exportDocumentKey([{ id: 'c', src: 'three' }] as PageRef[]));
  });
});
