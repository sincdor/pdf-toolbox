import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import { clearedValues, clearEditableFormValues, docHasEditableForms, docHasForms, fieldValueOf, fillAndFlatten, parseWidgets } from './forms';
import { pdfRectToDisplay, pdfToDisplay, displayToPdf } from './geometry';
import type { Doc, Source, Sources } from './types';
import { emptyDoc, setFormValue } from './workspace';

async function formPdf() {
  const d = await PDFDocument.create();
  const page = d.addPage([600, 800]);
  const form = d.getForm();
  const name = form.createTextField('nome');
  name.addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  const ok = form.createCheckBox('aceito');
  ok.addToPage(page, { x: 50, y: 650, width: 16, height: 16 });
  const dd = form.createDropdown('distrito');
  dd.addOptions(['Lisboa', 'Porto', 'Faro']);
  dd.addToPage(page, { x: 50, y: 600, width: 150, height: 24 });
  const rg = form.createRadioGroup('sexo');
  rg.addOptionToPage('M', page, { x: 50, y: 550, width: 14, height: 14 });
  rg.addOptionToPage('F', page, { x: 90, y: 550, width: 14, height: 14 });
  return d.save();
}

async function sigThenTextPdf() {
  const d = await PDFDocument.create();
  const page = d.addPage([600, 800]);
  const ctx = d.context;
  const sig = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of('assinatura'), F: 4, P: page.ref, Rect: [50, 100, 250, 150],
  }));
  const form = d.getForm();
  const acro = (form as unknown as { acroForm: { dict: { lookup(n: PDFName, t: unknown): PDFArray } } }).acroForm;
  acro.dict.lookup(PDFName.of('Fields'), PDFArray).push(sig);
  page.node.addAnnot(sig);
  form.createTextField('nome').addToPage(page, { x: 50, y: 700, width: 200, height: 24 });
  return d.save();
}

describe('fillAndFlatten', () => {
  it('um campo de assinatura sem aparência não impede de fixar os restantes', async () => {
    const { bytes, warnings } = await fillAndFlatten(await sigThenTextPdf(), { nome: 'Rui' });
    expect(warnings.some((w) => w.kind === 'flatten')).toBe(true);
    const re = await PDFDocument.load(bytes);
    expect(re.getForm().getFields()).toHaveLength(0);
    expect(re.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    // o valor ficou desenhado no conteúdo da página
    const xo = re.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    expect(xo?.keys().some((k) => k.asString().startsWith('/FlatWidget'))).toBe(true);
  });

  it('preenche, fixa e não deixa campos', async () => {
    const bytes = await formPdf();
    const { bytes: out, warnings } = await fillAndFlatten(bytes, { nome: 'João Açoriano', aceito: true, distrito: 'Porto', sexo: 'F', inexistente: 'x' });
    expect(warnings).toEqual([]);
    const re = await PDFDocument.load(out);
    expect(re.getForm().getFields()).toHaveLength(0);
    expect(re.getPageCount()).toBe(1);
    expect(re.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });

  it('funciona sem valores e ignora nomes desconhecidos', async () => {
    const { bytes, warnings } = await fillAndFlatten(await formPdf(), { fantasma: 'x', outro: true });
    expect(warnings).toEqual([]);
    expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(0);
  });

  it('um valor inválido salta o campo sem rebentar', async () => {
    const { bytes, warnings } = await fillAndFlatten(await formPdf(), { sexo: 'Z', nome: 'ok' });
    expect(warnings.some((w) => w.field === 'sexo')).toBe(true);
    expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(0);
  });

  it('caracteres que a fonte não codifica são substituídos com aviso', async () => {
    const { bytes, warnings } = await fillAndFlatten(await formPdf(), { nome: 'abc 漢字' });
    expect(warnings).toContainEqual({ field: 'nome', kind: 'replaced' });
    expect((await PDFDocument.load(bytes)).getForm().getFields()).toHaveLength(0);
  });
});

describe('buildPdf com formulários', () => {
  it('fixa os campos mesmo sem `warnings` (ex.: dividir)', async () => {
    const bytes = await formPdf();
    const src: Source = { id: 'a', name: 'a.pdf', bytes, pdf: null, color: '', pages: [{ view: [0, 0, 600, 800], rotate: 0 }], fields: [[{ name: 'nome', type: 'text', rect: [50, 700, 250, 724], value: '', readOnly: false }]] };
    const doc: Doc = { ...setFormValue({ ...emptyDoc, pages: [{ id: 'p', src: 'a', index: 0, rot: 0 }] }, 'a', 'nome', 'Ana') };
    const out = await PDFDocument.load(await buildPdf(doc, null, new Map([['a', src]]), { mode: 'vector', sigs: [] }));
    expect(out.getForm().getFields()).toHaveLength(0);
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    const plain = await PDFDocument.load(await fillAndFlatten(bytes, {}).then((r) => r.bytes));
    expect(plain.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });

  it('fixa os campos antes de copiar as páginas', async () => {
    const bytes = await formPdf();
    const src: Source = { id: 'a', name: 'a.pdf', bytes, pdf: null, color: '', pages: [{ view: [0, 0, 600, 800], rotate: 0 }], fields: [[{ name: 'nome', type: 'text', rect: [50, 700, 250, 724], value: '', readOnly: false }]] };
    const sources: Sources = new Map([['a', src]]);
    let doc: Doc = { ...emptyDoc, pages: [{ id: 'p', src: 'a', index: 0, rot: 0 }] };
    doc = setFormValue(doc, 'a', 'nome', 'Ana');
    expect(docHasForms(doc, sources)).toBe(true);
    const w: never[] = [];
    const out = await PDFDocument.load(await buildPdf(doc, null, sources, { mode: "vector", sigs: [], warnings: w }));
    expect(w).toEqual([]);
    expect(out.getForm().getFields()).toHaveLength(0);
    expect(out.getPageCount()).toBe(1);
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });
});

describe('parseWidgets', () => {
  it('converte as anotações do pdf.js', () => {
    const f = parseWidgets([
      { subtype: 'Link' },
      { subtype: 'Widget', fieldName: 't', fieldType: 'Tx', rect: [10, 40, 110, 20], fieldValue: 'olá', multiLine: true, maxLen: 5 },
      { subtype: 'Widget', fieldName: 'c', fieldType: 'Btn', checkBox: true, rect: [0, 0, 10, 10], fieldValue: 'Yes', exportValue: 'Yes' },
      { subtype: 'Widget', fieldName: 'c2', fieldType: 'Btn', checkBox: true, rect: [0, 0, 10, 10], fieldValue: 'Off', exportValue: 'Yes' },
      { subtype: 'Widget', fieldName: 'r', fieldType: 'Btn', radioButton: true, rect: [0, 0, 10, 10], fieldValue: 'B', buttonValue: 'A' },
      { subtype: 'Widget', fieldName: 'push', fieldType: 'Btn', pushButton: true, rect: [0, 0, 10, 10] },
      { subtype: 'Widget', fieldName: 's', fieldType: 'Ch', rect: [0, 0, 10, 10], fieldValue: ['x'], options: [{ exportValue: 'x', displayValue: 'Xis' }] },
      { subtype: 'Widget', fieldName: 'sig', fieldType: 'Sig', rect: [0, 0, 10, 10] },
    ]);
    expect(f.map((x) => [x.name, x.type, x.value])).toEqual([['t', 'text', 'olá'], ['c', 'checkbox', true], ['c2', 'checkbox', false], ['r', 'radio', 'B'], ['s', 'choice', 'Xis']]);
    expect(f[0]).toMatchObject({ rect: [10, 20, 110, 40], multiLine: true, maxLen: 5 });
    expect(f[3].buttonValue).toBe('A');
  });
  it('valores efetivos e limpeza', () => {
    const [t] = parseWidgets([{ subtype: 'Widget', fieldName: 't', fieldType: 'Tx', rect: [0, 0, 10, 10], fieldValue: 'a' }]);
    expect(fieldValueOf(t)).toBe('a');
    expect(fieldValueOf(t, { t: 'b' })).toBe('b');
    expect(clearedValues([t])).toEqual({ t: '' });
  });
});

describe('pdfToDisplay', () => {
  it('é o inverso de displayToPdf em todas as rotações', () => {
    const box: [number, number, number, number] = [10, 20, 310, 520];
    for (const rot of [0, 90, 180, 270]) {
      const [px, py] = displayToPdf(33, 71, box, rot);
      const [x, y] = pdfToDisplay(px, py, box, rot);
      expect([x, y]).toEqual([33, 71]);
    }
    expect(pdfRectToDisplay([10, 20, 110, 40], box, 0)).toEqual({ x: 0, y: 480, w: 100, h: 20 });
  });
});


describe('clearing editable forms', () => {
  it('skips encrypted and read-only fields and preserves unrelated values', () => {
    const field = (name: string, readOnly: boolean) => ({ name, type: 'text' as const, rect: [0, 0, 10, 10] as [number, number, number, number], value: 'original', readOnly });
    const source = (id: string, encrypted: boolean, fields: ReturnType<typeof field>[][]): Source => ({ id, name: id, encrypted, fields, pages: [], bytes: new Uint8Array(), pdf: null, color: '' });
    const sources: Sources = new Map([['protected', source('protected', true, [[field('secret', false)]])], ['normal', source('normal', false, [[field('editable', false), field('locked', true)], [field('otherPage', false)]])]]);
    const doc: Doc = { ...emptyDoc, pages: [{ id: 'p', src: 'protected', index: 0, rot: 0 }, { id: 'n', src: 'normal', index: 0, rot: 0 }], formValues: { protected: { secret: 'keep' }, normal: { editable: 'change', locked: 'keep', otherPage: 'keep' } } };
    expect(docHasEditableForms(doc, sources)).toBe(true);
    expect(clearEditableFormValues(doc, sources)).toEqual({ protected: { secret: 'keep' }, normal: { editable: '', locked: 'keep', otherPage: 'keep' } });
    expect(docHasEditableForms({ pages: [doc.pages[0]] }, sources)).toBe(false);
    expect(docHasEditableForms({ pages: [doc.pages[1]] }, new Map([['normal', source('normal', false, [[field('locked', true)]])]]))).toBe(false);
  });
});
