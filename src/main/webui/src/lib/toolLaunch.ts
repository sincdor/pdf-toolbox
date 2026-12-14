import type { ToolAction } from './toolRegistry';

/**
 * Workflows the organizer opens using its own dialog when it mounts with that
 * launch action (after a first import with no document, the launch lands in the
 * organizer, so this list must stay in sync with its initial dialog states).
 */
const organizerDialogActions: readonly ToolAction[] = ['translate', 'crop', 'text', 'tables', 'embeddedImages', 'rename', 'receipts', 'personalData', 'ocr'];

/** True when the organizer itself must open its workflow for this action on mount. */
export function opensOrganizerDialog(action: ToolAction): boolean {
  return organizerDialogActions.includes(action);
}

export function toolLaunch(action: ToolAction) {
  const mode = action === 'sign' || action === 'redact' ? 'sign' : 'organize';
  const dialog = action === 'batch' || action === 'split' || action === 'compress' || action === 'images' || action === 'export' || action === 'decorations' || action === 'properties' ? action : null;
  return { mode, dialog, organizerAction: action, editorTool: action === 'redact' ? 'redact' as const : undefined } as const;
}
