import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { PDFName, PDFDict, PDFSignature } from 'pdf-lib';
import { addNewFormFields, alignRects, fieldIssue, normalizeFields, readingOrder, sanitizeField, snapRect, validateNewFields, type NewFormField } from './createForms';

const widget = { pageId: 'p', x: 10, y: 20, w: 80, h: 20 };
const field = (type: NewFormField['type'], name: string): NewFormField => ({ name, type, required: true, widgets: [widget] });

describe('new AcroForms', () => {
  it('rejects invalid names, geometry, options and duplicate radio values', () => {
    expect(validateNewFields([field('text', 'a'), field('checkbox', 'a')])).toBe(false);
    expect(validateNewFields([field('text', 'a.b')])).toBe(false);
    expect(validateNewFields([{ ...field('text', 'a'), widgets: [{ ...widget, w: NaN }] }])).toBe(false);
    expect(validateNewFields([{ ...field('dropdown', 'a'), options: ['x', 'x'] }])).toBe(false);
    expect(validateNewFields([{ ...field('radio', 'a'), widgets: [{ ...widget, option: 'x' }, { ...widget, option: 'x' }] }])).toBe(false);
  });
  it('saves real required fields and radio options in the PDF', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([200, 300]);
    const fields: NewFormField[] = [field('text', 'name'), field('checkbox', 'agree'),
      { ...field('radio', 'choice'), widgets: [{ ...widget, option: 'one' }, { ...widget, y: 50, option: 'two' }] },
      { ...field('dropdown', 'list'), options: ['first', 'second'] }];
    addNewFormFields(pdf, fields, new Map([['p', { page, box: [0, 0, 200, 300], rotation: 0 }]]));
    const loaded = await PDFDocument.load(await pdf.save());
    const form = loaded.getForm();
    expect(form.getFields().map(f => f.getName())).toEqual(['name', 'agree', 'choice', 'list']);
    expect(form.getFields().every(f => f.isRequired())).toBe(true);
    expect(form.getRadioGroup('choice').getOptions()).toEqual(['one', 'two']);
    expect(form.getDropdown('list').getOptions()).toEqual(['first', 'second']);
    expect(form.getTextField('name').acroField.getWidgets()[0].getRectangle()).toMatchObject({ x: 10, y: 260, width: 80, height: 20 });
  });
  it.each([90, 180, 270])('places rotated widgets at the transformed bounds (%i)', async rotation => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage([200, 300]);
    addNewFormFields(pdf, [field('text', 'name')], new Map([['p', { page, box: [0, 0, 200, 300], rotation }]]));
    const rect = pdf.getForm().getTextField('name').acroField.getWidgets()[0].getRectangle();
    const expected = rotation === 90 ? { x: 20, y: 10, width: 20, height: 80 } : rotation === 180 ? { x: 110, y: 20, width: 80, height: 20 } : { x: 160, y: 210, width: 20, height: 80 };
    expect(rect).toEqual(expected);
  });
  it('rejects unknown pages before creating fields', async () => {
    const pdf = await PDFDocument.create();
    expect(() => addNewFormFields(pdf, [field('text', 'name')], new Map())).toThrow();
    expect(pdf.getForm().getFields()).toHaveLength(0);
  });
});

describe('F11 field types and properties', () => {
  const target = (page: ReturnType<PDFDocument['addPage']>) => new Map([['p', { page, box: [0, 0, 200, 300] as [number, number, number, number], rotation: 0 }]]);
  it('saves date and signature fields and default value, font size and max length', async () => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage([200, 300]);
    const fields: NewFormField[] = [
      { ...field('text', 'name'), defaultValue: 'Ana', fontSize: 14, maxLength: 20 },
      { ...field('date', 'when'), defaultValue: '2025-01-31' },
      { ...field('signature', 'sign'), widgets: [{ ...widget, y: 100, w: 120, h: 40 }] },
      { ...field('checkbox', 'agree'), defaultValue: true },
      { ...field('radio', 'pick'), widgets: [{ ...widget, y: 150, option: 'a' }, { ...widget, y: 180, option: 'b' }], defaultValue: 'b' },
      { ...field('dropdown', 'sel'), options: ['x', 'y'], defaultValue: 'y' }];
    addNewFormFields(pdf, fields, target(page));
    const loaded = await PDFDocument.load(await pdf.save());
    const form = loaded.getForm();
    expect(form.getFields().map(f => f.getName())).toEqual(['name', 'when', 'sign', 'agree', 'pick', 'sel']);
    const text = form.getTextField('name');
    expect(text.getText()).toBe('Ana'); expect(text.getMaxLength()).toBe(20);
    expect(text.acroField.getDefaultAppearance()).toContain('14 Tf');
    expect(form.getTextField('when').getText()).toBe('2025-01-31');
    const aa = form.getTextField('when').acroField.dict.lookup(PDFName.of('AA'), PDFDict);
    expect(aa.has(PDFName.of('F')) && aa.has(PDFName.of('K'))).toBe(true);
    expect(form.getField('sign')).toBeInstanceOf(PDFSignature);
    expect(form.getField('sign').isRequired()).toBe(true);
    expect(form.getCheckBox('agree').isChecked()).toBe(true);
    expect(form.getRadioGroup('pick').getSelected()).toBe('b');
    expect(form.getDropdown('sel').getSelected()).toEqual(['y']);
    expect(loaded.getPage(0).node.get(PDFName.of('Tabs'))).toEqual(PDFName.of('S'));
  });
  it('keeps annotation order equal to field order (tab order)', async () => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage([200, 300]);
    addNewFormFields(pdf, [field('text', 'second'), field('text', 'first')], target(page));
    const loaded = await PDFDocument.load(await pdf.save());
    const annots = loaded.getPage(0).node.Annots()!.asArray().map(r => loaded.context.lookup(r, PDFDict));
    const order = loaded.getForm().getFields().map(f => annots.indexOf(f.acroField.getWidgets()[0].dict));
    expect(loaded.getForm().getFields().map(f => f.getName())).toEqual(['second', 'first']);
    expect(order).toEqual([0, 1]);
  });
  it('flattens fields into the page content without leaving widgets', async () => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage([200, 300]);
    addNewFormFields(pdf, [{ ...field('text', 'name'), defaultValue: 'Ana' }, { ...field('signature', 'sign'), widgets: [{ ...widget, y: 100 }] }, { ...field('checkbox', 'agree'), defaultValue: true }], target(page), { flatten: true });
    const loaded = await PDFDocument.load(await pdf.save());
    expect(loaded.getForm().getFields()).toHaveLength(0);
    expect(loaded.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });
  it('validates the new properties', () => {
    expect(validateNewFields([{ ...field('text', 'a'), fontSize: -1 }])).toBe(false);
    expect(validateNewFields([{ ...field('checkbox', 'a'), maxLength: 5 }])).toBe(false);
    expect(validateNewFields([{ ...field('text', 'a'), maxLength: 2, defaultValue: 'abc' }])).toBe(false);
    expect(validateNewFields([{ ...field('checkbox', 'a'), defaultValue: 'x' }])).toBe(false);
    expect(validateNewFields([{ ...field('signature', 'a'), defaultValue: 'x' }])).toBe(false);
    expect(validateNewFields([{ ...field('dropdown', 'a'), options: ['x'], defaultValue: 'z' }])).toBe(false);
    expect(validateNewFields([{ ...field('date', 'a'), defaultValue: '2025-01-01', fontSize: 0, maxLength: 10 }])).toBe(true);
  });
  it('sanitizes defaults invalidated by an edit', () => {
    expect(sanitizeField({ ...field('radio', 'a'), widgets: [{ ...widget, option: 'q' }], defaultValue: 'old' }).defaultValue).toBeUndefined();
    expect(sanitizeField({ ...field('text', 'a'), maxLength: 2, defaultValue: 'abc' }).defaultValue).toBeUndefined();
    expect(sanitizeField({ ...field('text', 'a'), defaultValue: 'abc' }).defaultValue).toBe('abc');
  });
});

describe('F11 alignment, snapping and order', () => {
  it('snaps to the grid and to nearby edges', () => {
    expect(snapRect({ x: 12, y: 13, w: 50, h: 20 }, [], 5)).toMatchObject({ x: 10, y: 15 });
    expect(snapRect({ x: 101, y: 40, w: 50, h: 20 }, [{ x: 100, y: 200, w: 80, h: 20 }], 0, 4)).toMatchObject({ x: 100 });
    expect(snapRect({ x: 70, y: 40, w: 50, h: 20 }, [{ x: 100, y: 200, w: 80, h: 20 }], 0, 4).x).toBe(70);
    expect(snapRect({ x: 20, y: 40, w: 50, h: 20 }, [{ x: 100, y: 200, w: 80, h: 20 }], 0, 4).x).toBe(20);
    expect(snapRect({ x: 144, y: 40, w: 50, h: 20 }, [{ x: 100, y: 200, w: 80, h: 20 }], 0, 4).x).toBe(140); // left edge is within 4 of 140
  });
  it('aligns rectangles to the first one', () => {
    const r = [{ x: 10, y: 10, w: 100, h: 20 }, { x: 50, y: 60, w: 40, h: 10 }];
    expect(alignRects(r, 'left')[1].x).toBe(10);
    expect(alignRects(r, 'right')[1].x).toBe(70);
    expect(alignRects(r, 'center')[1].x).toBe(40);
    expect(alignRects(r, 'top')[1].y).toBe(10);
    expect(alignRects(r, 'bottom')[1].y).toBe(20);
    expect(alignRects(r, 'middle')[1].y).toBe(15);
  });
  it('orders fields top to bottom and left to right', () => {
    const a = { ...field('text', 'a'), widgets: [{ ...widget, x: 100, y: 10 }] }, b = { ...field('text', 'b'), widgets: [{ ...widget, x: 10, y: 11 }] }, c = { ...field('text', 'c'), widgets: [{ ...widget, x: 10, y: 80 }] };
    expect(readingOrder([c, a, b]).map(f => f.name)).toEqual(['b', 'a', 'c']);
  });
});

describe('field editing that leaves blank dropdown lines', () => {
  it('drops empty and repeated dropdown options instead of failing export and backup', async () => {
    const typed: NewFormField = { ...field('dropdown', 'list'), options: ['first', 'second', '', 'second', ' '], defaultValue: 'second' };
    expect(validateNewFields([typed])).toBe(false);
    const [normalized] = normalizeFields([typed]);
    expect(normalized.options).toEqual(['first', 'second']);
    expect(normalized.defaultValue).toBe('second');
    expect(fieldIssue([typed])).toBeNull();
    const { buildPdf } = await import('./build');
    const bytes = await buildPdf({ pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 0 }], placements: [], newFields: [typed] }, null, new Map(), { mode: 'vector', sigs: [] });
    expect((await PDFDocument.load(bytes)).getForm().getDropdown('list').getOptions()).toEqual(['first', 'second']);
  });
  it('reports what the user must fix', () => {
    expect(fieldIssue([field('text', '')])).toBe('name');
    expect(fieldIssue([field('text', 'a.b')])).toBe('name');
    expect(fieldIssue([field('text', 'a'), field('checkbox', 'a')])).toBe('duplicate');
    expect(fieldIssue([{ ...field('text', 'a'), widgets: [{ ...widget, w: 0 }] }])).toBe('size');
    expect(fieldIssue([{ ...field('dropdown', 'a'), options: ['', ' '] }])).toBe('options');
    expect(fieldIssue([field('text', 'a'), { ...field('dropdown', 'b'), options: ['x'] }])).toBeNull();
  });
});
