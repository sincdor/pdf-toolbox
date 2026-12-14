import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ destroy: vi.fn(async () => {}), getPage: vi.fn(async () => { throw new Error('broken page tree'); }) }));
vi.mock('./pdfjs', () => ({ pdfjs: { getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: mocks.getPage }), destroy: mocks.destroy }), PasswordResponses: {} }, sharedWorker: undefined }));
import { loadSource } from './sources';

it('destroys a loading task when page inspection fails after loading', async () => {
  await expect(loadSource(new Uint8Array(), 'broken.pdf')).rejects.toMatchObject({ name: 'AppError' });
  expect(mocks.getPage).toHaveBeenCalledOnce();
  expect(mocks.destroy).toHaveBeenCalledOnce();
});
