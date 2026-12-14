import { pt, type Messages } from '../i18n/messages';

/** Erro com mensagem traduzível: a interface mostra-o no idioma ativo. */
export class AppError extends Error {
  constructor(public readonly text: (t: Messages) => string) {
    super(text(pt));
    this.name = 'AppError';
  }
}

export function errorText(e: unknown, t: Messages): string {
  if (e instanceof AppError) return e.text(t);
  return t.errors.generic;
}
