import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pages, renderPage } from '../../site/generator';
describe('theme startup', () => {
  it('loads a same-origin blocking initializer before styles on the site', () => {
    const html = renderPage(pages()[0], 'https://site.example', 'https://app.example', '/site.js', '/site.css');
    expect(html.indexOf('<script src="/theme-init.js"></script>')).toBeGreaterThan(-1);
    expect(html.indexOf('/theme-init.js')).toBeLessThan(html.indexOf('/site.css'));
    expect(html.match(/class="theme-select"/g)).toHaveLength(2);
  });
  it('uses the same initializer in the app without inline script', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toContain('<script>');
  });
});
