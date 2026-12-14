import type { StartChoice } from '../lib/storage';

/** Always release the queue, including when the user dismisses the choice. */
export async function runLaunch(
  choose: () => Promise<StartChoice>,
  importFiles: (replace: boolean) => Promise<void>,
  finish: () => void,
): Promise<void> {
  try {
    const decision = await choose();
    if (decision !== 'cancel') await importFiles(decision === 'new');
  } finally {
    finish();
  }
}
