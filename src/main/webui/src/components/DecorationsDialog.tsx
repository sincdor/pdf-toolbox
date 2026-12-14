import { ChoiceRow, Button, Input, Select } from './DesignSystem';
import { useI18n } from '../i18n';
import { DEFAULT_PAGE_NUMBERS, DEFAULT_WATERMARK, NUMBER_FORMATS, NUMBER_POSITIONS, pageNumberLabel } from '../lib/decorations';
import type { Commit } from '../lib/history';
import type { Doc, NumberFormat, NumberPosition, PageNumbers, Watermark } from '../lib/types';
import { patchPageNumbers, patchWatermark } from '../lib/workspace';
import { Modal } from './Modal';

interface Props { doc: Doc; commit: Commit; onClose: () => void }

const PREVIEW_W = 150;
const PREVIEW_H = Math.round((PREVIEW_W * 297) / 210);
const PAGE_W = 595;

/** Página de exemplo desenhada com CSS: mostra a posição da numeração e a marca d'água. */
function Preview({ pn, wm, lang }: { pn: PageNumbers; wm: Watermark; lang: 'pt' | 'en' }) {
  const k = PREVIEW_W / PAGE_W;
  const label = pn.enabled ? pageNumberLabel(1, 10, pn, lang) : null;
  const [v, h] = pn.position.split('-');
  const margin = 28 * k;
  const numStyle = {
    position: 'absolute' as const, fontSize: Math.max(5, pn.fontSize * k), color: '#333', whiteSpace: 'nowrap' as const, lineHeight: 1,
    [v === 'bottom' ? 'bottom' : 'top']: margin,
    ...(h === 'left' ? { left: margin } : h === 'right' ? { right: margin } : { left: 0, right: 0, textAlign: 'center' as const }),
  };
  return (
    <div className="deco-preview" aria-hidden style={{ width: PREVIEW_W, height: PREVIEW_H }}>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} style={{ top: 28 + i * 14, width: i === 6 ? '40%' : '70%' }} />)}
      {wm.enabled && wm.text.trim() && (
        <span className="deco-wm" style={{
          fontSize: Math.max(6, wm.fontSize * k), color: wm.color, opacity: wm.opacity,
          transform: `translate(-50%, -50%) rotate(${-wm.angle}deg)`,
        }}>{wm.text}</span>
      )}
      {label && <span style={numStyle}>{label}</span>}
    </div>
  );
}

export function DecorationsDialog({ doc, commit, onClose }: Props) {
  const { t, lang } = useI18n();
  const d = t.deco;
  const pn: PageNumbers = doc.decorations?.pageNumbers ?? { ...DEFAULT_PAGE_NUMBERS, enabled: false };
  const wm: Watermark = doc.decorations?.watermark ?? { ...DEFAULT_WATERMARK, enabled: false };
  // alterações contínuas (sliders, escrita) agrupam-se numa só entrada do histórico
  const setPn = (patch: Partial<PageNumbers>, key?: string) => commit((x) => patchPageNumbers(x, patch), key && `deco:pn:${key}`);
  const setWm = (patch: Partial<Watermark>, key?: string) => commit((x) => patchWatermark(x, patch), key && `deco:wm:${key}`);
  const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : fallback);

  return (
    <Modal title={d.title} onClose={onClose} wide footer={<Button className="primary" onClick={onClose}>{t.common.close}</Button>}>
      <p className="muted small">{d.intro}</p>
      <div className="deco-grid">
        <div>
          <fieldset className={pn.enabled ? 'highlight' : ''}>
            <legend>{d.numbers}</legend>
            <ChoiceRow type="checkbox" checked={pn.enabled} onChange={(e) => setPn({ enabled: e.target.checked })}>{d.enable}</ChoiceRow>
            {pn.enabled && (
              <>
                <label><span className="lbl">{d.position}</span>
                  <Select value={pn.position} onChange={(e) => setPn({ position: e.target.value as NumberPosition })}>
                    {NUMBER_POSITIONS.map((p) => <option key={p} value={p}>{d.positions[p]}</option>)}
                  </Select>
                </label>
                <label><span className="lbl">{d.format}</span>
                  <Select value={pn.format} onChange={(e) => setPn({ format: e.target.value as NumberFormat })}>
                    {NUMBER_FORMATS.map((f) => <option key={f} value={f}>{pageNumberLabel(2, 10, { ...pn, format: f, skipFirst: false, startAt: 1 }, lang)}</option>)}
                  </Select>
                </label>
                <label><span className="lbl">{d.startAt}</span>
                  <Input type="number" className="num-input" value={pn.startAt} onChange={(e) => setPn({ startAt: Math.trunc(num(e.target.value, 1)) }, 'startAt')} />
                </label>
                <ChoiceRow type="checkbox" checked={pn.skipFirst} onChange={(e) => setPn({ skipFirst: e.target.checked })}>{d.skipFirst}</ChoiceRow>
                <label><span className="lbl">{d.fontSize} <output>{pn.fontSize} pt</output></span>
                  <Input type="range" min={6} max={24} value={pn.fontSize} onChange={(e) => setPn({ fontSize: Number(e.target.value) }, 'fs')} />
                </label>
              </>
            )}
          </fieldset>
          <fieldset className={wm.enabled ? 'highlight' : ''}>
            <legend>{d.watermark}</legend>
            <ChoiceRow type="checkbox" checked={wm.enabled} onChange={(e) => setWm({ enabled: e.target.checked })}>{d.enable}</ChoiceRow>
            {wm.enabled && (
              <>
                <label><span className="lbl">{d.text}</span>
                  <Input type="text" value={wm.text} placeholder={d.textPlaceholder} onChange={(e) => setWm({ text: e.target.value }, 'text')} />
                </label>
                <div className="chips">
                  {d.presets.map((p) => <Button key={p} type="button" className="chip" onClick={() => setWm({ text: p })}>{p}</Button>)}
                </div>
                <label><span className="lbl">{d.opacity} <output>{Math.round(wm.opacity * 100)}%</output></span>
                  <Input type="range" min={5} max={100} value={Math.round(wm.opacity * 100)} onChange={(e) => setWm({ opacity: Number(e.target.value) / 100 }, 'opacity')} />
                </label>
                <label><span className="lbl">{d.angle} <output>{wm.angle}°</output></span>
                  <Input type="range" min={-90} max={90} value={wm.angle} onChange={(e) => setWm({ angle: Number(e.target.value) }, 'angle')} />
                </label>
                <label><span className="lbl">{d.fontSize} <output>{wm.fontSize} pt</output></span>
                  <Input type="range" min={20} max={200} value={wm.fontSize} onChange={(e) => setWm({ fontSize: Number(e.target.value) }, 'wfs')} />
                </label>
                <label><span className="lbl">{d.color}</span>
                  <Input type="color" value={/^#[0-9a-f]{6}$/i.test(wm.color) ? wm.color : '#808080'} onChange={(e) => setWm({ color: e.target.value }, 'color')} />
                </label>
              </>
            )}
          </fieldset>
        </div>
        <div className="deco-side">
          <div className="lbl">{d.preview}</div>
          <Preview pn={pn} wm={wm} lang={lang} />
        </div>
      </div>
    </Modal>
  );
}
