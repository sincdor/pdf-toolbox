import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { AppError } from './errors';
import { pdfjs, sharedWorker } from './pdfjs';
import type { PasswordPrompt } from './sources';

/**
 * Opens PDF bytes with pdf.js, asking for the password when the file needs one (same flow as importing a file).
 * `locked` is true when a password was requested. The caller must `task.destroy()` when finished.
 * The password is only used by pdf.js in this tab; it is never stored.
 */
export async function openPdfWithPassword(bytes: Uint8Array, name: string, ask?: PasswordPrompt): Promise<{ task: PDFDocumentLoadingTask; pdf: PDFDocumentProxy; locked: boolean }> {
  const task = pdfjs.getDocument({ data: bytes.slice(), worker: sharedWorker, verbosity: 0 });
  let locked = false, cancelled = false;
  task.onPassword = (update: (password: string | Error) => void, reason: number) => {
    locked = true;
    if (!ask) { update(new Error('Password required')); return; }
    void ask(name, reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(password => {
      if (password === null) { cancelled = true; update(new Error('Password cancelled')); } else update(password);
    });
  };
  try {
    return { task, pdf: await task.promise, locked };
  } catch (e) {
    await task.destroy().catch(() => {});
    if (cancelled) throw new AppError(t => t.errors.passwordCancelled);
    if (locked || (e as Error)?.name === 'PasswordException') throw new AppError(t => t.errors.passwordProtected(name));
    throw e;
  }
}
