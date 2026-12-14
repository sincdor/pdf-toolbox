import { photoPaperSize } from './photoScan';
import { describe, expect, it } from 'vitest';
import { adaptiveThreshold, detectPaper, fullImage, landscape, orderQuad, paperAspect, fitOnPage } from './photoScan';

describe('photo scan', () => {
  it('orders the corners clockwise from the top left', () => {
    expect(orderQuad([{x:.9,y:.9},{x:.1,y:.9},{x:.9,y:.1},{x:.1,y:.1}])).toEqual([{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.9},{x:.1,y:.9}]);
  });
  it('detects paper orientation using image dimensions', () => {
    expect(landscape(fullImage(), 1200, 800)).toBe(true);
    expect(landscape(fullImage(), 800, 1200)).toBe(false);
  });
  it('keeps dark text and removes a gradual shadow', () => {
    const w = 120, h = 80, pixels = new Uint8ClampedArray(w*h*4);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) { const i=(y*w+x)*4, v = x >= 55 && x < 59 && y >= 25 && y < 55 ? 20 : 110 + x; pixels[i]=pixels[i+1]=pixels[i+2]=v; pixels[i+3]=255; }
    adaptiveThreshold(pixels,w,h,12);
    expect(pixels[(40*w+56)*4]).toBe(0);
    expect(pixels[(40*w+20)*4]).toBe(255);
    expect(pixels[(40*w+100)*4]).toBe(255);
  });
  it('detects a contrasting sheet on a dark background', () => {
    const w = 100, h = 100, pixels = new Uint8ClampedArray(w*h*4);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) { const i=(y*w+x)*4, v=x>=20 && x<=80 && y>=15 && y<=85 ? 230 : 30; pixels[i]=pixels[i+1]=pixels[i+2]=v; pixels[i+3]=255; }
    const q = detectPaper(pixels,w,h);
    expect(q[0].x).toBeCloseTo(.2, 1); expect(q[0].y).toBeCloseTo(.15, 1);
    expect(q[2].x).toBeCloseTo(.8, 1); expect(q[2].y).toBeCloseTo(.85, 1);
  });
  it('falls back to the full image when there are no edges', () => {
    expect(detectPaper(new Uint8ClampedArray(40*40*4).fill(255),40,40)).toEqual(fullImage());
  });
  it.each([
    [[225,30], [369,173], [171,370], [30,227]],
    [[65,55], [325,85], [295,345], [90,310]],
  ])('fits all four corners of a rotated or perspective sheet', (...vertices) => {
    const w = 400, h = 400, pixels = new Uint8ClampedArray(w*h*4);
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const inside = vertices.every(([ax,ay], i) => { const [bx,by] = vertices[(i+1)%4]; return (bx-ax)*(y-ay)-(by-ay)*(x-ax) >= 0; });
      const v = inside ? 230 : 30, k = (y*w+x)*4;
      pixels[k]=pixels[k+1]=pixels[k+2]=v; pixels[k+3]=255;
    }
    const q = detectPaper(pixels,w,h);
    for (const [x,y] of vertices) expect(Math.min(...q.map(p => Math.hypot(p.x*399-x,p.y*399-y)))).toBeLessThan(12);
  });
  it('estimates paper proportions and fits them without stretching', () => {
    expect(paperAspect(fullImage(), 850, 1100)).toBeCloseTo(8.5/11);
    expect(paperAspect(fullImage(), 500, 1500)).toBeCloseTo(1/3);
    const fitted = fitOnPage(1/3, 595, 842);
    expect(fitted.width / fitted.height).toBeCloseTo(1/3);
    expect(fitted.height).toBeCloseTo(842);
    expect(fitted.x).toBeGreaterThan(0);
  });

});

it('uses Letter dimensions in both orientations', () => {
  expect(photoPaperSize('letter', false)).toEqual([612, 792]);
  expect(photoPaperSize('letter', true)).toEqual([792, 612]);
});
