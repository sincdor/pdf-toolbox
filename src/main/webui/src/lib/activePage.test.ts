import { describe, expect, it } from 'vitest';
import { activePageRootMargin, editorPageTarget } from './activePage';

describe('active page observer margin', () => {
  it('uses a band in the upper third of the viewer height', () => {
    expect(activePageRootMargin(800)).toBe('-240px 0px -480px 0px');
    expect(activePageRootMargin(500)).toBe('-150px 0px -300px 0px');
  });

  it('handles a viewer that has not been laid out yet', () => {
    expect(activePageRootMargin(0)).toBe('-0px 0px -0px 0px');
  });
});

describe('editor page action target', () => {
  it('uses the active page and replaces a deleted target', () => {
    expect(editorPageTarget(['one', 'two', 'three'], 'three')).toBe('three');
    expect(editorPageTarget(['one', 'two'], 'three')).toBe('one');
    expect(editorPageTarget(['one', 'two'], null)).toBe('one');
    expect(editorPageTarget([], 'three')).toBeNull();
  });
});
