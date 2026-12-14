// Test helper: builds a self-signed certificate and a PDF carrying a detached PKCS#7 signature, using only node:crypto.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

const cat = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)));
const len = n => n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]);
const der = (tag, ...parts) => { const b = cat(...parts); return cat([tag], len(b.length), b); };
const seq = (...p) => der(0x30, ...p), set = (...p) => der(0x31, ...p), octet = b => der(0x04, b);
const oid = s => {
  const n = s.split('.').map(Number); const out = [n[0] * 40 + n[1]];
  for (const v of n.slice(2)) { const stack = [v & 127]; let x = v >> 7; while (x) { stack.unshift((x & 127) | 128); x >>= 7; } out.push(...stack); }
  return der(0x06, Buffer.from(out));
};
const int = b => { b = Buffer.from(b); if (b[0] & 128) b = cat([0], b); return der(0x02, b); };
const nul = () => Buffer.from([5, 0]);
const utf8 = s => der(0x0c, Buffer.from(s, 'utf8'));
const utc = d => der(0x17, Buffer.from(d.toISOString().replace(/^\d\d(\d\d)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d).*$/, '$1$2$3$4$5$6Z')));
const name = (cn, org) => seq(...(org ? [set(seq(oid('2.5.4.10'), utf8(org)))] : []), set(seq(oid('2.5.4.3'), utf8(cn))));

/** @param {{ algorithm?: 'rsa' | 'ec', commonName?: string, organization?: string, notBefore?: Date, notAfter?: Date, text?: string }} [o] */
export function makeSignedPdf(o = {}) {
  const algorithm = o.algorithm ?? 'rsa', cn = o.commonName ?? 'Ana Teste', text = o.text ?? 'Contract amount 100 EUR';
  const notBefore = o.notBefore ?? new Date('2024-01-01T00:00:00Z'), notAfter = o.notAfter ?? new Date('2035-01-01T00:00:00Z');
  const { publicKey, privateKey } = algorithm === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: 2048 }) : generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const sigAlg = algorithm === 'rsa' ? seq(oid('1.2.840.113549.1.1.11'), nul()) : seq(oid('1.2.840.10045.4.3.2'));
  const issuer = name(cn, o.organization ?? 'Test CA');
  const serial = Buffer.from([0x01, 0x23, 0x45]);
  const tbs = seq(der(0xa0, int([2])), int(serial), sigAlg, issuer, seq(utc(notBefore), utc(notAfter)), issuer, publicKey.export({ type: 'spki', format: 'der' }));
  const cert = seq(tbs, sigAlg, der(0x03, [0], sign('sha256', tbs, privateKey)));
  const placeholder = 16384;

  const objs = [];
  const content = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  objs[1] = '<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[5 0 R]/SigFlags 3>>>>';
  objs[2] = '<</Type/Pages/Kids[3 0 R]/Count 1>>';
  objs[3] = '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 6 0 R/Resources<</Font<</F1 7 0 R>>>>/Annots[5 0 R]>>';
  objs[4] = `<</Type/Sig/Filter/Adobe.PPKLite/SubFilter/adbe.pkcs7.detached/ByteRange[0 0000000000 0000000000 0000000000]/Contents<${'0'.repeat(placeholder)}>/M(D:20250101000000Z)>>`;
  objs[5] = '<</Type/Annot/Subtype/Widget/FT/Sig/T(Signature1)/V 4 0 R/Rect[0 0 0 0]/P 3 0 R/F 132>>';
  objs[6] = `<</Length ${content.length}>>\nstream\n${content}\nendstream`;
  objs[7] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>';
  let out = '%PDF-1.7\n'; const offsets = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offsets.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  const at = out.indexOf('<' + '0'.repeat(placeholder) + '>');
  const first = at, second = at + placeholder + 2, total = out.length;
  out = out.replace('[0 0000000000 0000000000 0000000000]', `[0 ${String(first).padStart(10, '0')} ${String(second).padStart(10, '0')} ${String(total - second).padStart(10, '0')}]`);
  const bytes = Buffer.from(out, 'latin1');
  const signed = cat(bytes.subarray(0, first), bytes.subarray(second));
  const messageDigest = createHash('sha256').update(signed).digest();
  const attrs = [
    seq(oid('1.2.840.113549.1.9.3'), set(oid('1.2.840.113549.1.7.1'))),
    seq(oid('1.2.840.113549.1.9.5'), set(utc(new Date('2025-01-01T00:00:00Z')))),
    seq(oid('1.2.840.113549.1.9.4'), set(octet(messageDigest))),
  ];
  const attrBody = cat(...attrs);
  const signature = sign('sha256', der(0x31, attrBody), privateKey);
  const signerInfo = seq(int([1]), seq(issuer, int(serial)), seq(oid('2.16.840.1.101.3.4.2.1'), nul()), der(0xa0, attrBody), sigAlg.length ? (algorithm === 'rsa' ? seq(oid('1.2.840.113549.1.1.1'), nul()) : sigAlg) : sigAlg, octet(signature));
  const signedData = seq(int([1]), set(seq(oid('2.16.840.1.101.3.4.2.1'), nul())), seq(oid('1.2.840.113549.1.7.1')), der(0xa0, cert), set(signerInfo));
  const cms = seq(oid('1.2.840.113549.1.7.2'), der(0xa0, signedData));
  if (cms.length * 2 > placeholder) throw new Error('Signature too large');
  const hex = cms.toString('hex').toUpperCase().padEnd(placeholder, '0');
  bytes.write(hex, first + 1, 'latin1');
  return { pdf: new Uint8Array(bytes), certificate: new Uint8Array(cert), text };
}

/** Changes a byte inside the signed range (the visible text), keeping the length. */
export function tamperPdf(pdf, from = 'amount 100', to = 'amount 900') {
  const text = Buffer.from(pdf).toString('latin1');
  const i = text.indexOf(from); if (i < 0) throw new Error('Text not found');
  const copy = new Uint8Array(pdf); copy.set(Buffer.from(to, 'latin1'), i); return copy;
}

/** Appends an incremental-update-like trailer after the signed range. */
export function appendAfterSigning(pdf) {
  return new Uint8Array(cat(pdf, '\n% edited after signing\n'));
}
