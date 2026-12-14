/** Keep the measured editor, including any validation message, inside the page. */
export function inlineEditorTop(runTop: number, pageHeight: number, editorHeight: number): number {
  return Math.max(0, Math.min(runTop, pageHeight - editorHeight));
}
