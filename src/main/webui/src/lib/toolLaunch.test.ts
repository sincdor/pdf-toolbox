import { describe, expect, it } from 'vitest';
import { opensOrganizerDialog, toolLaunch } from './toolLaunch';
import { toolRegistry } from './toolRegistry';
import type { ToolAction } from './toolRegistry';

/** Destinos apenas de navegação (mudar de vista) e ações que App.launchTool trata diretamente. */
const plainNavigation: ReadonlySet<ToolAction> = new Set(['organize', 'merge', 'sign']);
const appHandled: ReadonlySet<ToolAction> = new Set(['idcopy', 'receipts', 'compare', 'heic']);

describe('tool launch', () => {
  it('opens the intended controls after import or for an existing document', () => {
    expect(toolLaunch('ocr')).toMatchObject({ mode: 'organize', organizerAction: 'ocr', dialog: null });
    expect(toolLaunch('redact')).toMatchObject({ mode: 'sign', editorTool: 'redact' });
    expect(toolLaunch('text')).toMatchObject({ mode: 'organize', organizerAction: 'text' });
    expect(toolLaunch('images').dialog).toBe('images');
    expect(toolLaunch('export').dialog).toBe('export');
  });
  it('marks every organizer-internal workflow so its dialog opens after the first import (regression: receipts was skipped)', () => {
    for (const action of ['crop', 'text', 'tables', 'embeddedImages', 'rename', 'receipts', 'personalData', 'ocr'] as const) {
      expect(opensOrganizerDialog(action)).toBe(true);
    }
    for (const action of ['organize', 'merge', 'sign', 'redact', 'split', 'compress', 'images', 'decorations', 'properties', 'export'] as const) {
      expect(opensOrganizerDialog(action)).toBe(false);
    }
  });
  it('resolves each catalog action to exactly one launch destination', () => {
    for (const action of toolRegistry('en').map(tool => tool.action)) {
      const launch = toolLaunch(action);
      const editorTool = launch.editorTool !== undefined;
      const hasIntendedDestination = launch.dialog !== null || opensOrganizerDialog(action) || appHandled.has(action) || editorTool || plainNavigation.has(action);
      expect(hasIntendedDestination).toBe(true);
      // um fluxo só pode ter um destino de abertura: diálogo da app OU diálogo do organizador
      expect(launch.dialog !== null && opensOrganizerDialog(action)).toBe(false);
      expect(launch.organizerAction).toBe(action);
    }
  });
});
