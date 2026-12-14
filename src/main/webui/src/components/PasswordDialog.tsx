import { Button, Input } from './DesignSystem';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { Modal } from './Modal';

export function PasswordDialog({ name, incorrect, onSubmit }: { name: string; incorrect: boolean; onSubmit: (password: string | null) => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  return <Modal title={t.password.title} onClose={() => onSubmit(null)} footer={<><Button type="button" onClick={() => onSubmit(null)}>{t.common.cancel}</Button><Button type="submit" form="password-form" className="primary">{t.password.open}</Button></>}>
    <p>{t.password.prompt(name)}</p>
    {incorrect && <p role="alert">{t.password.incorrect}</p>}
    <form id="password-form" onSubmit={(e) => { e.preventDefault(); onSubmit(password); }}>
      <label>{t.password.label}<Input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    </form>
  </Modal>;
}
