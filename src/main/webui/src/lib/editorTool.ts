import type { Tool } from './marks';
import type { NewFormField } from './createForms';

/** Selecting a regular editing tool always exits form-field creation. */
export function selectEditorTool(tool: Tool): { tool: Tool; formMode: boolean; formType: NewFormField['type'] | null } {
  return { tool, formMode: false, formType: null };
}
