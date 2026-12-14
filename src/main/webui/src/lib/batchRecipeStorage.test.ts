import { describe, expect, it } from 'vitest';
import { RECIPE_STORAGE_KEY, recipeSnapshotForEvent } from './batchRecipeStorage';

const consent = 'consent';
const stored = JSON.stringify([{ version: 1, name: 'Saved', operations: [{ id: 'compress', params: { level: 'balanced' } }] }]);
describe('batch recipe cross-tab snapshots', () => {
  it('invalidates recipes when consent is revoked or data is cleared', () => {
    expect(recipeSnapshotForEvent(consent, consent, false, stored)).toEqual([]);
    expect(recipeSnapshotForEvent(RECIPE_STORAGE_KEY, consent, true, null)).toEqual([]);
    expect(recipeSnapshotForEvent(null, consent, true, null)).toEqual([]);
  });
  it('uses the current stored snapshot and ignores unrelated events', () => {
    expect(recipeSnapshotForEvent(consent, consent, true, stored)?.[0].name).toBe('Saved');
    expect(recipeSnapshotForEvent(RECIPE_STORAGE_KEY, consent, true, 'invalid')).toEqual([]);
    expect(recipeSnapshotForEvent('other', consent, true, stored)).toBeUndefined();
  });
});
