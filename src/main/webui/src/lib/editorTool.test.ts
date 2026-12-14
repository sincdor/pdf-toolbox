import { describe, expect, it } from 'vitest';
import { selectEditorTool } from './editorTool';

describe('selectEditorTool', () => {
  it.each(['text', 'signature'] as const)('exits field creation when selecting %s', tool => {
    const creating = { tool: 'signature', formMode: true, formType: 'checkbox' };
    expect({ ...creating, ...selectEditorTool(tool) }).toEqual({ tool, formMode: false, formType: null });
  });
});
