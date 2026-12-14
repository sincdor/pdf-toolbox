import type { Tool } from './marks';

export const TOOLS = ['translate', 'heic', 'sign', 'batch', 'merge', 'compress', 'split', 'redact', 'idcopy', 'images', 'ocr', 'organize', 'crop', 'rename', 'text', 'tables', 'embeddedImages', 'receipts', 'personalData', 'decorations', 'properties', 'compare', 'export'] as const;
export type EmbedTool = typeof TOOLS[number];
export function parseEmbedParams(search: string) {
  const params = new URLSearchParams(search);
  const tool = TOOLS.find(id => id === params.get('tool')) ?? null;
  return { embedded: false, tool };
}

/** A known embedded tool locks navigation; unknown tools retain the normal start screen. */
export function canOpenTool(embeddedTool: EmbedTool | null, target: EmbedTool): boolean {
  return embeddedTool === null || embeddedTool === target;
}

export function canUseEditorTool(embeddedTool: EmbedTool | null, tool: Tool): boolean {
  if (embeddedTool === 'redact') return tool === 'redact';
  if (embeddedTool === 'sign') return tool !== 'redact';
  return true;
}

