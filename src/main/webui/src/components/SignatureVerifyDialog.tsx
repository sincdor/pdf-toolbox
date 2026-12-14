import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { verifyPdfSignatures, type SignatureReport } from '../lib/signatureVerify';
import type { Sources } from '../lib/types';
import { Button, Input } from './DesignSystem';
import { Modal } from './Modal';

interface Result { name: string; reports: SignatureReport[] | null; error?: boolean }

function Report({ r }: { r: SignatureReport }) {
  const { t, lang } = useI18n();
  const v = t.verifySig;
  const fmt = (d: Date) => d.toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const headline = r.status === 'valid' ? (r.modifiedAfterSigning ? v.validModified : v.valid) : r.status === 'invalid' ? v.invalid : v.indeterminate;
  const tone = r.status === 'valid' && !r.modifiedAfterSigning ? 'ok' : r.status === 'invalid' ? 'bad' : 'warn';
  return <section className={`sig-report ${tone}`} data-status={r.status} data-modified={r.modifiedAfterSigning ? 'true' : 'false'}>
    <h5>{v.signature(r.index + 1)}: <span className="sig-headline">{headline}</span></h5>
    <p className="small">{v.reasons[r.reason]}</p>
    {r.modifiedAfterSigning && <p className="small">{v.modified}</p>}
    {r.coversWholeFile && <p className="small muted">{v.whole}</p>}
    <dl className="properties-list">
      {r.fieldName && <div><dt>{v.field}</dt><dd>{r.fieldName}</dd></div>}
      {r.signer && <>
        <div><dt>{v.signer}</dt><dd>{r.signer.subject}{r.signer.selfSigned ? ` (${v.selfSigned})` : ''}</dd></div>
        <div><dt>{v.issuer}</dt><dd>{r.signer.issuer}</dd></div>
        <div><dt>{v.validity}</dt><dd>{fmt(r.signer.notBefore)} – {fmt(r.signer.notAfter)}</dd></div>
        <div><dt>{v.serial}</dt><dd>{r.signer.serial}</dd></div>
      </>}
      {r.signingTime && <div><dt>{v.signingTime}</dt><dd>{fmt(r.signingTime)}{r.signedAt === 'certificate-valid' ? ` — ${v.certOk}` : r.signedAt === 'certificate-expired-or-not-yet-valid' ? ` — ${v.certBad}` : ''}</dd></div>}
      {r.digestAlgorithm && <div><dt>{v.algorithms}</dt><dd>{r.digestAlgorithm}</dd></div>}
    </dl>
  </section>;
}

export function SignatureVerifyDialog({ sources, onClose }: { sources: Sources; onClose: () => void }) {
  const { t } = useI18n();
  const v = t.verifySig;
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Result[] = [];
      for (const s of sources.values()) {
        try { out.push({ name: s.name, reports: await verifyPdfSignatures(s.bytes) }); } catch { out.push({ name: s.name, reports: null, error: true }); }
      }
      if (live) { setResults(out); setBusy(false); }
    })();
    return () => { live = false; };
  }, [sources]);
  const pick = async (files: FileList | null) => {
    const file = files?.[0]; if (!file) return;
    setBusy(true);
    let r: Result;
    try { r = { name: file.name, reports: await verifyPdfSignatures(new Uint8Array(await file.arrayBuffer())) }; } catch { r = { name: file.name, reports: null, error: true }; }
    setResults(prev => [...prev, r]); setBusy(false);
    if (input.current) input.current.value = '';
  };
  return <Modal title={v.title} onClose={onClose} wide footer={<><Button onClick={() => input.current?.click()}>{v.choose}</Button><Button className="primary" onClick={onClose}>{t.common.close}</Button></>}>
    <p className="muted small">{v.intro}</p>
    <p className="sig-trust" role="note"><strong>{v.trust}</strong></p>
    <Input ref={input} type="file" accept="application/pdf,.pdf" hidden data-testid="verify-input" aria-label={v.choose} onChange={e => void pick(e.target.files)} />
    <p role="status" className="muted small">{busy ? v.verifying : ''}</p>
    {results.map((r, i) => <section key={i} className="sig-file"><h4>{r.name}</h4>
      {r.error || !r.reports ? <p role="alert">{v.error}</p> : !r.reports.length ? <p className="muted">{v.none}</p> : r.reports.map(rep => <Report key={rep.index} r={rep} />)}
    </section>)}
  </Modal>;
}
