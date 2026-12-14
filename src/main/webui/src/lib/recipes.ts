/** Untrusted recipe files contain data only; operation identifiers never select executable code. */
export type RecipeOperation =
  | { id: 'rotate'; params: { degrees: 90 | 180 | 270 } }
  | { id: 'protect'; params: Record<string, never> }
  | { id: 'rename'; params: { pattern: string } }
  | { id: 'split'; params: { pagesPerFile: number } }
  | { id: 'removeBlank'; params: { threshold: number } }
  | { id: 'ocr'; params: { language: 'por' | 'eng' | 'por+eng' } }
  | { id: 'compress'; params: { level: 'light' | 'balanced' | 'strong' } }
  | { id: 'stripMetadata'; params: Record<string, never> }
  | { id: 'pageNumbers'; params: { startAt: number } }
  | { id: 'watermark'; params: { text: string; opacity: number } }
  | { id: 'sizeTarget'; params: { bytes: number } }
  | { id: 'export'; params: { mode: 'vector' | 'scan' } };

export interface Recipe { version: 1; name: string; operations: RecipeOperation[] }

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}
function keys(value: Record<string, unknown>, expected: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === expected.length && expected.every(k => Object.hasOwn(value, k));
}
function number(value: unknown, min: number, max: number, integer = false): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value));
}
function oneOf(value: unknown, options: readonly string[]): boolean { return typeof value === 'string' && options.includes(value); }

/** Validate the entire imported structure; reject unknown properties and operations. */
export function isRecipe(value: unknown): value is Recipe {
  if (!object(value) || !keys(value, ['version', 'name', 'operations']) || value.version !== 1 ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120 ||
      !Array.isArray(value.operations) || value.operations.length < 1 || value.operations.length > 32) return false;
  return value.operations.every((op: unknown) => {
    if (!object(op) || !keys(op, ['id', 'params']) || !object(op.params)) return false;
    const p = op.params;
    switch (op.id) {
      case 'rotate': return keys(p, ['degrees']) && (p.degrees === 90 || p.degrees === 180 || p.degrees === 270);
      // Passwords are supplied at execution time, never stored in recipe JSON.
      case 'protect': return keys(p, []);
      case 'rename': return keys(p, ['pattern']) && typeof p.pattern === 'string' && !!p.pattern.trim() && p.pattern.length <= 120 && !/[\\/\x00-\x1f]/.test(p.pattern);
      case 'split': return keys(p, ['pagesPerFile']) && number(p.pagesPerFile, 1, 100000, true);
      case 'removeBlank': return keys(p, ['threshold']) && number(p.threshold, 0, 0.02);
      case 'ocr': return keys(p, ['language']) && oneOf(p.language, ['por', 'eng', 'por+eng']);
      case 'compress': return keys(p, ['level']) && oneOf(p.level, ['light', 'balanced', 'strong']);
      case 'stripMetadata': return keys(p, []);
      case 'pageNumbers': return keys(p, ['startAt']) && number(p.startAt, 1, 100000, true);
      case 'watermark': return keys(p, ['text', 'opacity']) && typeof p.text === 'string' && !!p.text.trim() && p.text.length <= 200 && number(p.opacity, 0, 1);
      case 'sizeTarget': return keys(p, ['bytes']) && number(p.bytes, 1, 1024 * 1024 * 1024, true);
      case 'export': return keys(p, ['mode']) && oneOf(p.mode, ['vector', 'scan']);
      default: return false;
    }
  });
}

/** The batch engine applies page edits first, then splits, compresses and protects.
 * Reject sequences it cannot preserve rather than silently reordering them. */
export function isBatchRecipe(value: unknown): value is Recipe {
  if (!isRecipe(value)) return false;
  let phase = 0;
  const once = new Set<string>();
  let decorated = false;
  for (const op of value.operations) {
    if (op.id === 'rename') {
      if (once.has(op.id)) return false;
      once.add(op.id); continue;
    }
    if (['ocr', 'stripMetadata', 'sizeTarget'].includes(op.id)) return false;
    const rank = op.id === 'split' || (op.id === 'pageNumbers' && phase === 1) ? 1 : op.id === 'compress' ? 2 : op.id === 'protect' ? 3 : 0;
    if (rank < phase) return false;
    phase = rank;
    if (['split', 'compress', 'protect', 'export', 'watermark', 'pageNumbers'].includes(op.id)) {
      if (once.has(op.id)) return false;
      once.add(op.id);
    }
    if (op.id === 'rotate' && decorated) return false;
    if (op.id === 'watermark' || op.id === 'pageNumbers') decorated = true;
  }
  return true;
}

/** Keep duplicates valid even when the original name is at the import limit. */
export function duplicateBatchRecipe(recipe: Recipe, suffix: string): Recipe {
  const ending = ` (${suffix})`.slice(0, 119);
  const name = recipe.name.slice(0, 120 - ending.length).trimEnd() || recipe.name.slice(0, 1);
  return { ...recipe, name: name + ending };
}
