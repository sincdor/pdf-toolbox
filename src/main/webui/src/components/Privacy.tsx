import { Check, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { pt, en } from '../i18n/messages';
import { StableText, Button } from './DesignSystem';
import { Modal } from './Modal';

/** Selo de privacidade no cabeçalho; ao clicar explica o que acontece aos ficheiros. */
export function PrivacyBadge({ onSettings }: { onSettings: () => void }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="privacy-badge" title={t.privacy.title} onClick={() => setOpen(true)}>
        <ShieldCheck size={15} /> <span className="long"><StableText pt={pt.privacy.badge} en={en.privacy.badge} lang={lang} /></span><span className="short"><StableText pt={pt.privacy.badgeShort} en={en.privacy.badgeShort} lang={lang} /></span>
      </Button>
      {open && <PrivacyDialog onClose={() => setOpen(false)} onSettings={() => { setOpen(false); onSettings(); }} />}
    </>
  );
}

export function PrivacyDialog({ onClose, onSettings }: { onClose: () => void; onSettings: () => void }) {
  const { t } = useI18n();
  return (
    <Modal title={t.privacy.title} onClose={onClose} footer={<Button className="primary" onClick={onClose}>{t.common.close}</Button>}>
      <PrivacyPoints />
      <Button onClick={onSettings}>{t.storage.settings}</Button>
    </Modal>
  );
}

export function PrivacyPoints() {
  const { t } = useI18n();
  return (
    <>
      <p className="muted">{t.privacy.lead}</p>
      <ul className="privacy-points">
        {t.privacy.points.map((p) => <li key={p}><Check size={16} strokeWidth={2.6} /> <span>{p}</span></li>)}
      </ul>
    </>
  );
}

/** Versão em destaque para o ecrã inicial. */
export function PrivacyPanel() {
  const { t } = useI18n();
  return (
    <section className="privacy-panel" aria-labelledby="privacy-title">
      <div className="privacy-icon"><ShieldCheck size={22} /></div>
      <div>
        <h3 id="privacy-title">{t.privacy.title}</h3>
        <PrivacyPoints />
      </div>
    </section>
  );
}
