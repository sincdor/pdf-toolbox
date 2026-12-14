import { ChoiceRow, Button, Input } from './DesignSystem';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import type { Commit } from '../lib/history';
import { DEFAULT_OUTPUT_METADATA, patchOutputMetadata } from '../lib/metadata';
import { inspectSource } from '../lib/sourceMetadata';
import type { Doc, OutputMetadata, Source, Sources } from '../lib/types';
import { Modal } from './Modal';

type Details = Awaited<ReturnType<typeof inspectSource>>;

function SourceDetails({ source }: { source: Source }) {
  const { t } = useI18n();
  const p = t.properties;
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { let active = true; inspectSource(source).catch(() => { throw new AppError((t) => t.properties.error); }).then((d) => { if (active) setDetails(d); }, (e) => { if (active) setError(e); }); return () => { active = false; }; }, [source]);
  const yesNo = (v: boolean | null) => v === null ? p.unknown : v ? p.yes : p.no;
  const info = details?.info ?? {};
  const value = (key: string) => details?.values[key] || p.none;
  const rows: [string, string, boolean?][] = [
    [p.titleField, value('Title')], [p.author, value('Author'), !!details?.values.Author], [p.subject, value('Subject'), !!details?.values.Subject],
    [p.keywords, value('Keywords'), !!details?.values.Keywords], [p.creator, value('Creator'), !!details?.values.Creator], [p.producer, value('Producer'), !!details?.values.Producer],
    [p.created, value('CreationDate')], [p.modified, value('ModDate')], [p.version, value('PDFFormatVersion')],
    [p.pages, String(source.pages.length)], [p.size, `${(source.originalSize ?? source.bytes.length).toLocaleString()} B`],
    [p.encrypted, yesNo(details?.encrypted ?? null)], [p.forms, details ? yesNo(typeof info.IsAcroFormPresent === 'boolean' ? info.IsAcroFormPresent || !!info.IsXFAPresent : null) : p.unknown],
    [p.javascript, yesNo(details?.js ?? null)], [p.attachments, yesNo(details?.attachments ?? null)],
  ];
  return <section className="properties-source"><h4>{source.name}</h4>{error ? <p role="alert">{errorText(error, t)}</p> : !details ? <p>{p.loading}</p> : <dl className="properties-list">{rows.map(([label, v, sensitive]) => <div key={label}><dt>{label}</dt><dd>{v} {sensitive && <span className="properties-warning">{p.sensitive}</span>}</dd></div>)}</dl>}</section>;
}

export function PropertiesDialog({ doc, sources, commit, onClose }: { doc: Doc; sources: Sources; commit: Commit; onClose: () => void }) {
  const { t } = useI18n(); const p = t.properties;
  const meta = { ...DEFAULT_OUTPUT_METADATA, ...doc.outputMeta };
  const set = (patch: Partial<OutputMetadata>, key?: string) => commit((d) => patchOutputMetadata(d, patch), key && `metadata:${key}`);
  const fields = [['title', p.titleField], ['author', p.author], ['subject', p.subject], ['keywords', p.keywords]] as const;
  return <Modal title={p.title} onClose={onClose} wide footer={<Button className="primary" onClick={onClose}>{t.common.close}</Button>}>
    <p className="muted small">{p.intro}</p>
    <fieldset><legend>{p.output}</legend>
      {fields.map(([key, label]) => <label key={key}><span className="lbl">{label}</span><Input type="text" value={meta[key]} onChange={(e) => set({ [key]: e.target.value }, key)} /></label>)}
      <ChoiceRow type="checkbox" checked={meta.strip} onChange={(e) => set({ strip: e.target.checked })}>{p.strip}</ChoiceRow>
      {meta.strip && <p className="muted small">{p.stripHint}</p>}
      <ChoiceRow type="checkbox" checked={meta.producer} onChange={(e) => set({ producer: e.target.checked })}>{p.producerOption}</ChoiceRow>
    </fieldset>
    <h4>{p.sources}</h4>{[...sources.values()].map((source) => <SourceDetails key={source.id} source={source} />)}
  </Modal>;
}
