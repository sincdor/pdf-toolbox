import { AppError } from './errors';
import { imageDimensionsWithinBudget } from './rasterBudget';

/** Reject unrecognized or oversized images before the browser decodes them. */
export async function validateImageBudget(file: Blob): Promise<void> {
  const allowed = imageDimensionsWithinBudget(new Uint8Array(await file.arrayBuffer()));
  if (allowed === null) throw new AppError(t => t.errors.invalidImage);
  if (!allowed) throw new AppError(t => t.errors.imageTooLarge);
}
