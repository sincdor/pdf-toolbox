import { describe, expect, it } from 'vitest';
import { inlineEditorTop } from './inlineEditor';

describe('inline editor positioning', () => {
  it('keeps both the input and a wrapped validation message inside the page', () => {
    expect(inlineEditorTop(190, 210, 44)).toBe(166);
    expect(inlineEditorTop(190, 210, 85)).toBe(125);
    expect(inlineEditorTop(20, 210, 85)).toBe(20);
    expect(inlineEditorTop(-10, 210, 85)).toBe(0);
    expect(inlineEditorTop(20, 30, 85)).toBe(0);
  });
});
