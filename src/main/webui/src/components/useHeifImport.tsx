import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { Button } from './DesignSystem';
import { Modal } from './Modal';

/** Collection prompts are cancellable even while a workflow is busy. */
export function useHeifImport() {
  const { t } = useI18n();
  const [request, setRequest] = useState<{ name: string; resolve: (value: boolean | null) => void } | null>(null);
  const pending = useRef<typeof request>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const cancel = () => { pending.current?.resolve(null); pending.current = null; setRequest(null); };
  const options = (name: string, signal: AbortSignal) => ({
    signal,
    choose: () => new Promise<boolean | null>(resolve => {
      if (signal.aborted) { resolve(null); return; }
      const done = (value: boolean | null) => { signal.removeEventListener('abort', abort); pending.current = null; setRequest(null); resolve(value); };
      const abort = () => done(null);
      signal.addEventListener('abort', abort, { once: true });
      const next = { name, resolve: done }; pending.current = next; setRequest(next);
    }),
    notice: (firstFrame: boolean) => setNotices(old => [...old, `${name}: ${firstFrame ? t.heif.sequenceFrame : t.heif.sequence}`]),
  });
  const ui = <>{request && <Modal title={t.heif.collectionTitle} onClose={cancel} footer={<><Button onClick={() => request.resolve(false)}>{t.heif.primary}</Button><Button onClick={() => request.resolve(true)}>{t.heif.all}</Button></>}><p>{request.name}</p><p>{t.heif.collectionDescription}</p></Modal>}{notices.map((notice, i) => <p role="status" key={i}>{notice}</p>)}</>;
  return { options, cancel, clear: () => setNotices([]), ui };
}
