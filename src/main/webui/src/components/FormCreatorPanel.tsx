import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useI18n } from '../i18n';
import { alignRects, fieldIssue, NEW_FIELD_TYPES, readingOrder, sanitizeField, type AlignMode, type NewFieldType, type NewFormField } from '../lib/createForms';
import type { Commit } from '../lib/history';
import type { Doc } from '../lib/types';
import { Button, Checkbox, Input, Select, Textarea } from './DesignSystem';

interface Props {
  doc: Doc; commit: Commit;
  formType: NewFieldType | null; setFormType: (t: NewFieldType | null) => void;
  fieldIndex: number | null; setFieldIndex: (i: number | null) => void;
  widgetIndex: number; setWidgetIndex: (i: number) => void;
  snap: boolean; setSnap: (v: boolean) => void;
}

const ALIGNS: [AlignMode, 'alignLeft' | 'alignCenter' | 'alignRight' | 'alignTop' | 'alignMiddle' | 'alignBottom'][] = [['left', 'alignLeft'], ['center', 'alignCenter'], ['right', 'alignRight'], ['top', 'alignTop'], ['middle', 'alignMiddle'], ['bottom', 'alignBottom']];

/** The form-field creator of Sign mode: types, properties, alignment, tab order and flatten. */
export function FormCreatorPanel({ doc, commit, formType, setFormType, fieldIndex, setFieldIndex, widgetIndex, setWidgetIndex, snap, setSnap }: Props) {
  const { t } = useI18n();
  const c = t.createForms;
  const fields = doc.newFields ?? [];
  const field = fieldIndex === null ? undefined : fields[fieldIndex];
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const setFields = (fn: (f: NewFormField[]) => NewFormField[], key?: string) => commit(d => ({ ...d, newFields: fn(d.newFields ?? []) }), key);
  const patchField = (patch: Partial<NewFormField>) => { if (fieldIndex === null) return; setFields(fs => fs.map((f, i) => i === fieldIndex ? sanitizeField({ ...f, ...patch }) : f), `field:${fieldIndex}`); };
  const patchWidget = (patch: Partial<NewFormField['widgets'][number]>) => patchField({ widgets: field!.widgets.map((w, i) => i === widgetIndex ? { ...w, ...patch } : w) });
  const move = (i: number, dir: -1 | 1) => {
    const to = i + dir; if (to < 0 || to >= fields.length) return;
    setFields(fs => { const n = fs.slice(); [n[i], n[to]] = [n[to], n[i]]; return n; });
    if (fieldIndex === i) setFieldIndex(to); else if (fieldIndex === to) setFieldIndex(i);
  };
  const align = (mode: AlignMode) => {
    const picked = fields.filter(f => checked.has(f.name));
    if (picked.length < 2) return;
    const anchor = picked[0].widgets[0];
    setFields(fs => fs.map(f => {
      if (!checked.has(f.name) || f === picked[0]) return f;
      const group = f.widgets.filter(w => w.pageId === anchor.pageId);
      if (!group.length) return f;
      const moved = alignRects([anchor, ...group.slice(0, 1)], mode)[1];
      return { ...f, widgets: f.widgets.map(w => w === group[0] ? { ...w, x: moved.x, y: moved.y } : w) };
    }));
  };
  const toggle = (n: string) => setChecked(prev => { const next = new Set(prev); if (!next.delete(n)) next.add(n); return next; });
  const dv = field?.defaultValue;
  const options = field?.type === 'radio' ? field.widgets.map(w => w.option ?? '') : field?.options ?? [];
  const issue = fieldIssue(fields);
  return <section className="form-creator" aria-label={c.title}>
    <strong>{c.title}</strong> <span>{c.hint}</span>
    <div>{NEW_FIELD_TYPES.map(type => <Button key={type} type="button" aria-pressed={formType === type} onClick={() => setFormType(formType === type ? null : type)}>{c[type]}</Button>)}</div>
    <div>
      <label><Checkbox checked={snap} onChange={e => setSnap(e.target.checked)} /> {c.snap}</label>
      <label><Checkbox checked={!!doc.flattenNewFields} onChange={e => commit(d => ({ ...d, flattenNewFields: e.target.checked }))} /> {c.flatten}</label>
    </div>
    {issue && <p role="alert" className="form-issue small">{c.issue[issue]}</p>}
    {fields.length > 0 && <fieldset className="form-tab-order"><legend>{c.tabOrder}</legend>
      {fields.map((f, i) => <div key={i} className="form-field-row">
        <label><Checkbox checked={checked.has(f.name)} onChange={() => toggle(f.name)} aria-label={`${c.alignPick}: ${f.name}`} /></label>
        <Button type="button" aria-pressed={fieldIndex === i} onClick={() => { setFieldIndex(i); setWidgetIndex(0); setFormType(null); }}>{c.select}: {f.name}</Button>
        <Button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`${c.tabUp}: ${f.name}`} title={c.tabUp}><ArrowUp size={14} /></Button>
        <Button type="button" disabled={i === fields.length - 1} onClick={() => move(i, 1)} aria-label={`${c.tabDown}: ${f.name}`} title={c.tabDown}><ArrowDown size={14} /></Button>
      </div>)}
      <Button type="button" onClick={() => setFields(readingOrder)}>{c.tabReading}</Button>
      <div role="group" aria-label={c.align}>{ALIGNS.map(([mode, key]) => <Button key={mode} type="button" disabled={checked.size < 2} onClick={() => align(mode)}>{c[key]}</Button>)}</div>
    </fieldset>}
    {field && <div>
      <label>{c.name} <Input value={field.name} onChange={e => patchField({ name: e.target.value })} /></label>
      <label><Checkbox checked={field.required} onChange={e => patchField({ required: e.target.checked })} /> {c.required}</label>
      {field.type === 'dropdown' && <label>{c.options}<Textarea value={(field.options ?? []).join('\n')} onChange={e => patchField({ options: e.target.value.split('\n') })} /></label>}
      {field.type === 'radio' && <><Button type="button" onClick={() => { const last = field.widgets[field.widgets.length - 1]; patchField({ widgets: [...field.widgets, { ...last, y: last.y + last.h + 5, option: String(field.widgets.length + 1) }] }); setWidgetIndex(field.widgets.length); }}>{c.addOption}</Button>{field.widgets.map((w, i) => <Button type="button" key={i} onClick={() => setWidgetIndex(i)}>{w.option}</Button>)}<label>{c.option}<Input value={field.widgets[widgetIndex]?.option ?? ''} onChange={e => patchWidget({ option: e.target.value })} /></label></>}
      {field.type !== 'signature' && <label>{c.defaultValue}
        {field.type === 'checkbox' ? <Checkbox checked={dv === true} onChange={e => patchField({ defaultValue: e.target.checked })} />
          : field.type === 'radio' || field.type === 'dropdown' ? <Select value={typeof dv === 'string' ? dv : ''} onChange={e => patchField({ defaultValue: e.target.value })}><option value="">{c.none}</option>{options.filter(Boolean).map(o => <option key={o} value={o}>{o}</option>)}</Select>
          : <Input value={typeof dv === 'string' ? dv : ''} onChange={e => patchField({ defaultValue: e.target.value })} />}
      </label>}
      {field.type !== 'checkbox' && field.type !== 'radio' && field.type !== 'signature' && <label>{c.fontSize}<Input type="number" min={0} max={144} value={field.fontSize ?? 0} onChange={e => patchField({ fontSize: Math.max(0, Number(e.target.value) || 0) })} /></label>}
      {(field.type === 'text' || field.type === 'date') && <label>{c.maxLength}<Input type="number" min={1} max={65535} value={field.maxLength ?? ''} onChange={e => patchField({ maxLength: e.target.value === '' ? undefined : Math.max(1, Math.floor(Number(e.target.value)) || 1) })} /></label>}
      {(['x', 'y', 'w', 'h'] as const).map(k => <label key={k}>{c[k === 'w' ? 'width' : k === 'h' ? 'height' : k]}<Input type="number" min={k === 'w' || k === 'h' ? 1 : 0} value={field.widgets[widgetIndex]?.[k] ?? 0} onChange={e => patchWidget({ [k]: Number(e.target.value) })} /></label>)}
      <Button type="button" onClick={() => { setFields(fs => fs.filter((_, i) => i !== fieldIndex)); setFieldIndex(null); }}>{c.remove}</Button>
    </div>}
  </section>;
}
