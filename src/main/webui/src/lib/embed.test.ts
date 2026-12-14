import { describe, expect, it } from 'vitest';
import { canOpenTool, canUseEditorTool, parseEmbedParams, TOOLS } from './embed';

describe('tool navigation', () => {
  it('accepts only known tool identifiers and never enables embedding', () => {
    for (const tool of TOOLS) expect(parseEmbedParams(`?embed=1&tool=${tool}`)).toEqual({ embedded: false, tool });
    expect(parseEmbedParams('?tool=unknown')).toEqual({ embedded: false, tool: null });
  });
  it('retains the existing tool filters', () => {
    expect(canOpenTool(null, 'sign')).toBe(true);
    expect(canUseEditorTool(null, 'redact')).toBe(true);
  });
});
