import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { errorText } from '../lib/errors';
import { deletePack, downloadPack, onPacksChanged, packInstalled, packs, type Direction } from '../lib/translationPacks';
import { Button } from './DesignSystem';

export function TranslationPacks() {
  const { t } = useI18n();
  const [installed, setInstalled] = useState<Record<Direction, boolean>>({ pten: false, enpt: false });
  const [busy, setBusy] = useState<Direction | null>(null); const [progress, setProgress] = useState(0); const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { let active = true; let version = 0; const refresh = () => { const current = ++version; void Promise.all([packInstalled('pten'), packInstalled('enpt')]).then(([pten, enpt]) => { if (active && current === version) setInstalled({ pten, enpt }); }).catch(e => { if (active && current === version) setError(errorText(e, t)); }); }; const unsubscribe = onPacksChanged(refresh); refresh(); return () => { active = false; unsubscribe(); controller.current?.abort(); }; }, []);
  async function change(direction: Direction) {
    setError(''); setBusy(direction); setProgress(0); const abort = new AbortController(); controller.current = abort;
    try { if (installed[direction]) await deletePack(direction); else await downloadPack(direction, abort.signal, setProgress);  }
    catch (e) { if (!abort.signal.aborted) setError(errorText(e, t)); }
    finally { controller.current = null; setBusy(null); }
  }
  return <section aria-label={t.translation.title}><h3>{t.translation.title}</h3><p>{t.translation.description}</p>{(['pten', 'enpt'] as const).map(direction => <div key={direction} className="translation-pack"><p><strong>{direction === 'pten' ? t.translation.pten : t.translation.enpt}</strong> · {t.translation.size((packs[direction].reduce((n, f) => n + f[2], 0) / 1000000).toFixed(1))} · {installed[direction] ? t.translation.installed : t.translation.missing}</p>{busy === direction ? <><progress max={1} value={progress} aria-label={t.translation.progress} /> <Button onClick={() => controller.current?.abort()}>{t.common.cancel}</Button></> : <Button disabled={busy !== null} onClick={() => void change(direction)}>{installed[direction] ? t.storage.delete : t.translation.download}</Button>}</div>)}{error && <p role="alert">{error}</p>}</section>;
}
