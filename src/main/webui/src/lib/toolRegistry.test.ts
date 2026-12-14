import { describe, expect, it } from 'vitest';
import { searchTools, toolRegistry } from './toolRegistry';

describe('tool registry', () => {
  it('keeps unique actions aligned between languages', () => {
    const pt = toolRegistry('pt').map(tool => tool.action);
    expect(new Set(pt).size).toBe(pt.length);
    expect(toolRegistry('en').map(tool => tool.action)).toEqual(pt);
  });
  it.each([['rename', 'rename'], ['renomear', 'rename'], ['crop', 'crop'], ['recortar', 'crop'], ['receipts', 'receipts'], ['identificação', 'idcopy'], ['ocr', 'ocr'], ['redact', 'redact'], ['excel', 'tables']])('finds %s in both languages', (query, action) => {
    for (const lang of ['pt', 'en'] as const) expect(searchTools(query, lang).map(item => item.action)).toContain(action);
  });
});
