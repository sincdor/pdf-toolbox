import { Input, Select } from './DesignSystem';
import { memo, useMemo } from 'react';
import { useI18n } from '../i18n';
import { fieldValueOf } from '../lib/forms';
import { pdfRectToDisplay, type PageGeom } from '../lib/geometry';
import type { FormField, FormValue } from '../lib/types';

interface Props {
  fields: FormField[];
  geom: PageGeom;
  zoom: number;
  offset?: { x: number; y: number };
  values: Record<string, FormValue> | undefined;
  /** identifica esta página no ecrã (páginas duplicadas partilham valores mas não o grupo DOM dos rádios) */
  pageId: string;
  onChange: (name: string, value: FormValue) => void;
}

/** Controlos HTML por cima dos campos do PDF (AcroForm), na posição exata de cada widget. */
export const FormLayer = memo(function FormLayer({ fields, geom, zoom, offset, values, pageId, onChange }: Props) {
  const { t } = useI18n();
  // ordem de tabulação = ordem de leitura na página (de cima para baixo, da esquerda para a direita)
  const placed = useMemo(() => fields
    .map((f) => ({ f, r: pdfRectToDisplay(f.rect, geom.box, geom.rotation) }))
    .sort((a, b) => (Math.abs(a.r.y - b.r.y) > 4 ? a.r.y - b.r.y : a.r.x - b.r.x)),
  [fields, geom.box, geom.rotation]);

  return (
    <div className="form-layer">
      {placed.map(({ f, r }, i) => {
        const val = fieldValueOf(f, values);
        // dimensões locais (sem rodar) e rotação CSS, para o texto correr ao longo do campo em páginas rodadas
        const lw = f.rect[2] - f.rect[0], lh = f.rect[3] - f.rect[1];
        const style = {
          left: (r.x - (offset?.x ?? 0) + r.w / 2 - lw / 2) * zoom, top: (r.y - (offset?.y ?? 0) + r.h / 2 - lh / 2) * zoom, width: lw * zoom, height: lh * zoom,
          transform: geom.rotation ? `rotate(${geom.rotation}deg)` : undefined,
        };
        const fs = Math.max(6, Math.min(lh * 0.62, 14)) * zoom;
        const cls = 'formctl' + (f.readOnly ? ' ro' : '');
        const label = f.name;
        const key = `${f.name}:${i}`;
        switch (f.type) {
          case 'text':
            return f.multiLine
              ? <textarea key={key} className={cls} style={{ ...style, fontSize: Math.min(11, fs / zoom) * zoom }} value={String(val)} maxLength={f.maxLen}
                  readOnly={f.readOnly} aria-label={label} title={label} onChange={(e) => onChange(f.name, e.target.value)} />
              : <Input key={key} type="text" className={cls} style={{ ...style, fontSize: fs }} value={String(val)} maxLength={f.maxLen}
                  readOnly={f.readOnly} aria-label={label} title={label} onChange={(e) => onChange(f.name, e.target.value)} />;
          case 'checkbox':
            return (
              <span key={key} className={cls + ' box'} style={style}>
                <Input type="checkbox" checked={val === true} disabled={f.readOnly} aria-label={label} title={label} onChange={(e) => onChange(f.name, e.target.checked)} />
              </span>
            );
          case 'radio':
            return (
              <span key={key} className={cls + ' box'} style={style}>
                <Input type="radio" name={`${pageId}:${f.name}`} checked={val === f.buttonValue && val !== ''} disabled={f.readOnly}
                  aria-label={`${label}: ${f.buttonValue}`} title={`${label}: ${f.buttonValue}`} onChange={() => onChange(f.name, f.buttonValue ?? '')} />
              </span>
            );
          case 'choice':
            return (
              <Select key={key} className={cls} style={{ ...style, fontSize: fs }} value={String(val)} disabled={f.readOnly}
                aria-label={label} title={label} onChange={(e) => onChange(f.name, e.target.value)}>
                <option value="">{t.sign.formChoose}</option>
                {String(val) && !f.options?.includes(String(val)) && <option value={String(val)}>{String(val)}</option>}
                {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            );
        }
      })}
    </div>
  );
});
