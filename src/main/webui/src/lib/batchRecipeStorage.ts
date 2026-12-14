import { isBatchRecipe, type Recipe } from './recipes';

export const RECIPE_STORAGE_KEY = 'pdf-toolbox.recipes.v1';

export function parseBatchRecipes(value: string | null): Recipe[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isBatchRecipe) : [];
  } catch { return []; }
}

/** Re-read the current snapshot, not the potentially stale value carried by a storage event. */
export function recipeSnapshotForEvent(key: string | null, consentKey: string, enabled: boolean, stored: string | null): Recipe[] | undefined {
  if (key !== null && key !== consentKey && key !== RECIPE_STORAGE_KEY) return undefined;
  return enabled ? parseBatchRecipes(stored) : [];
}
