import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function luminance(hex: string) {
  const h = hex.slice(1); const full = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  const rgb = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
}
function ratio(a: string, b: string) { const values = [luminance(a), luminance(b)].sort((x, y) => x - y); return (values[1] + .05) / (values[0] + .05); }
function tokens(block: string) { return Object.fromEntries([...block.matchAll(/--([\w-]+)\s*:\s*(#[\da-fA-F]{3,6})\b/g)].map(m => [m[1], m[2]])); }
describe('semantic contrast', () => {
  for (const file of ['src/styles.css', 'site/site.css']) it(file, () => {
    const css = readFileSync(file, 'utf8');
    const light = tokens(css.match(/:root\s*\{([^}]+)\}/)![1]);
    const dark = { ...light, ...tokens(css.match(/:root:not\(\[data-theme[=]["']?light["']?\]\)\s*\{([^}]+)\}/)![1]) };
    const explicitDark = { ...light, ...tokens(css.match(/:root\[data-theme[=]["']?dark["']?\]\s*\{([^}]+)\}/)![1]) };
    for (const [name, theme] of Object.entries({ light, dark, explicitDark })) {
      const check = (fg: string, bg: string, minimum = 4.5) => expect(ratio(fg, bg), `${name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(minimum);
      for (const fg of ['text', 'muted', 'accent']) for (const bg of ['bg', 'panel', 'panel-2']) check(theme[fg], theme[bg]);
      for (const bg of ['bg', 'panel', 'panel-2']) check(theme.accent, theme[bg], 3); // focus indicator
      check(theme['accent-text'], theme.accent);
      if (file === 'src/styles.css') {
        check(theme['page-control'], '#fff', 3); // page outline, handle and signature selection border
        check(theme['page-control-text'], theme['page-control'], 3); // signature selection check icon
        check(theme['accent-text'], theme['accent-2']); // primary hover
        check(theme['danger-text'], theme.panel); // destructive hover
        check('#fff', theme.danger); // destructive button
        check('#fff', theme.ok); // completed step
      }
    }
  });
});
