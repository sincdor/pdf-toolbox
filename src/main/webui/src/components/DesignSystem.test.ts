import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SegmentedControl } from './DesignSystem';

// FormLayer renders PDF form widgets, whose native elements are positioned as an overlay.
// DesignSystem owns the native implementations of the shared controls.
const allowlist: Record<string, string> = {
  'components/DesignSystem.tsx': 'Native implementations of design-system primitives',
  'components/FormLayer.tsx': 'PDF form widget overlay',
};
const nativeControls = new Set(['button', 'input', 'select', 'textarea']);

function componentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? componentFiles(path) : entry.name.endsWith('.tsx') ? [path] : [];
  });
}

it('keeps native controls inside the design system or the PDF widget overlay', () => {
  const root = join(process.cwd(), 'src');
  const violations: string[] = [];
  for (const path of [join(root, 'App.tsx'), ...componentFiles(join(root, 'components'))]) {
    const name = relative(root, path).replaceAll('\\', '/');
    if (name in allowlist) continue;
    const source = readFileSync(path, 'utf8');
    for (const match of source.matchAll(/<(button|input|select|textarea)\b/g)) {
      if (!nativeControls.has(match[1])) continue;
      const line = source.slice(0, match.index).split('\n').length;
      violations.push(`${name}:${line} <${match[1]}>`);
    }
  }
  expect(violations).toEqual([]);
});

it('preserves the semantics and styling of segmented control variants', () => {
  expect(renderToStaticMarkup(createElement(SegmentedControl, { 'aria-label': 'Language' }))).toBe('<div aria-label="Language" role="group" class="seg "></div>');
  expect(renderToStaticMarkup(createElement(SegmentedControl, { variant: 'plain', 'aria-label': 'Theme' }))).toBe('<div aria-label="Theme" role="group"></div>');
  expect(renderToStaticMarkup(createElement(SegmentedControl, { variant: 'navigation' }))).toBe('<nav class="tabs "></nav>');
});
