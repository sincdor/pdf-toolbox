import type { StartChoice } from './storage';

/** Ask how an ID copy should join the current document before opening its dialog. */
export async function startIdCopy(choose: () => Promise<StartChoice>, open: (replace: boolean) => void): Promise<void> {
  const choice = await choose();
  if (choice !== 'cancel') open(choice === 'new');
}
