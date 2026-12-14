import { describe, expect, it } from 'vitest';
import { matchesTool } from './toolSearch';

describe('tool search', () => {
  it('matches accents, case, aliases and multiple words', () => {
    expect(matchesTool('PAGINAS rodar', 'Organizar páginas', 'rodar juntar')).toBe(true);
    expect(matchesTool('merge', 'Organizar', 'merge join')).toBe(true);
    expect(matchesTool('rodar assinatura', 'rodar páginas')).toBe(false);
  });
  it('shows all tools for an empty query', () => expect(matchesTool('  ', 'Assinar')).toBe(true));
});
