import { ChoiceRow, Input } from './DesignSystem';
import { useState } from 'react';
import { useI18n } from '../i18n';
import type { Protection } from '../lib/encryption';

export function ProtectionFields({ value, onChange }: { value: Protection; onChange: (value: Protection) => void }) {
  const { t } = useI18n();
  const x = t.protection;
  const [show, setShow] = useState(false);
  const patch = (p: Partial<Protection>) => onChange({ ...value, ...p });
  return <fieldset>
    <legend>{x.title}</legend>
    <ChoiceRow type="checkbox" checked={value.enabled} onChange={e => patch({ enabled: e.target.checked })}>{x.enable}</ChoiceRow>
    {value.enabled && <div className="indent">
      <label>{x.user}<Input type={show ? 'text' : 'password'} autoComplete="new-password" value={value.password} onChange={e => patch({ password: e.target.value })} /></label>
      <label>{x.confirm}<Input type={show ? 'text' : 'password'} autoComplete="new-password" value={value.confirm} onChange={e => patch({ confirm: e.target.value })} /></label>
      <label>{x.owner}<Input type={show ? 'text' : 'password'} autoComplete="new-password" value={value.owner} onChange={e => patch({ owner: e.target.value })} /></label>
      <ChoiceRow type="checkbox" checked={show} onChange={e => setShow(e.target.checked)}>{x.show}</ChoiceRow>
      <p className="muted small">{x.ownerHint}</p>
      <ChoiceRow type="checkbox" checked={value.printing} onChange={e => patch({ printing: e.target.checked })}>{x.printing}</ChoiceRow>
      <ChoiceRow type="checkbox" checked={value.copying} onChange={e => patch({ copying: e.target.checked })}>{x.copying}</ChoiceRow>
      <ChoiceRow type="checkbox" checked={value.editing} onChange={e => patch({ editing: e.target.checked })}>{x.editing}</ChoiceRow>
      <p className="muted small">{x.permissionsHint}</p>
    </div>}
  </fieldset>;
}
