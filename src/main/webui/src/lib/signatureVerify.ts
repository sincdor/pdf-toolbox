import { signatureRange } from './signatureRange';

/* Offline verification of PDF digital signatures (adbe.pkcs7.detached / adbe.pkcs7.sha1 / ETSI.CAdES.detached).
 * It checks the CMS signature mathematically and that the signed byte ranges still hash to the signed digest.
 * It does NOT validate the certificate chain, revocation, trust anchors or legal validity. */

// ---------- minimal DER reader ----------
export interface Der { tag: number; start: number; header: number; length: number; bytes: Uint8Array }

export function readDer(bytes: Uint8Array, offset = 0): Der {
  if (offset + 2 > bytes.length) throw new Error('DER truncated');
  const tag = bytes[offset];
  if ((tag & 0x1f) === 0x1f) throw new Error('DER high tag numbers unsupported');
  let length = bytes[offset + 1], header = 2;
  if (length & 0x80) {
    const n = length & 0x7f;
    if (n === 0 || n > 4 || offset + 2 + n > bytes.length) throw new Error('DER bad length');
    length = 0;
    for (let i = 0; i < n; i++) length = length * 256 + bytes[offset + 2 + i];
    header = 2 + n;
  }
  if (offset + header + length > bytes.length) throw new Error('DER truncated');
  return { tag, start: offset, header, length, bytes: bytes.subarray(offset, offset + header + length) };
}
const body = (d: Der) => d.bytes.subarray(d.header);
function children(d: Der): Der[] {
  const out: Der[] = [];
  const b = body(d);
  for (let o = 0; o < b.length;) { const c = readDer(b, o); out.push(c); o += c.header + c.length; }
  return out;
}
const SEQ = 0x30, SET = 0x31, INT = 0x02, OCT = 0x04, OID = 0x06;
const expect = (d: Der | undefined, tag: number): Der => { if (!d || d.tag !== tag) throw new Error('Unexpected DER structure'); return d; };

export function oidOf(d: Der): string {
  const b = body(expect(d, OID));
  const parts: number[] = [];
  let v = 0;
  for (let i = 0; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { if (!parts.length) parts.push(Math.min(2, Math.floor(v / 40)), v - 40 * Math.min(2, Math.floor(v / 40))); else parts.push(v); v = 0; }
  }
  return parts.join('.');
}

const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const stripZeros = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; return b.subarray(i); };

// ---------- names, certificates ----------
const RDN_NAMES: Record<string, string> = { '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.5': 'serialNumber', '1.2.840.113549.1.9.1': 'E', '2.5.4.4': 'SN', '2.5.4.42': 'GN' };

function decodeString(d: Der): string {
  const b = body(d);
  if (d.tag === 0x1e) { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i] * 256 + b[i + 1]); return s; }
  if (d.tag === 0x0c || d.tag === 0x13 || d.tag === 0x16 || d.tag === 0x14) return d.tag === 0x0c ? new TextDecoder().decode(b) : String.fromCharCode(...b);
  return new TextDecoder().decode(b);
}

export function nameToString(name: Der): string {
  return children(expect(name, SEQ)).flatMap(set => children(expect(set, SET)).map(atv => {
    const [type, value] = children(expect(atv, SEQ));
    const oid = oidOf(type);
    return `${RDN_NAMES[oid] ?? oid}=${decodeString(value)}`;
  })).join(', ');
}

function parseTime(d: Der): Date {
  const s = String.fromCharCode(...body(d));
  const m = d.tag === 0x17 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s);
  if (!m) throw new Error('Bad time');
  const year = d.tag === 0x17 ? (Number(m[1]) >= 50 ? 1900 : 2000) + Number(m[1]) : Number(m[1]);
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
}

export interface CertInfo {
  subject: string; issuer: string; serial: string; notBefore: Date; notAfter: Date; selfSigned: boolean;
  /** Raw pieces used to match the signer and import the key. */
  raw: { issuer: Uint8Array; subject: Uint8Array; serial: Uint8Array; spki: Uint8Array; ski?: Uint8Array };
}

export function parseCertificate(der: Uint8Array): CertInfo {
  const cert = expect(readDer(der), SEQ);
  const tbs = expect(children(cert)[0], SEQ);
  let kids = children(tbs);
  if (kids[0]?.tag === 0xa0) kids = kids.slice(1); // explicit version
  const [serial, , issuer, validity, subject, spki, ...rest] = kids;
  const [nb, na] = children(expect(validity, SEQ));
  let ski: Uint8Array | undefined;
  const ext = rest.find(r => r.tag === 0xa3);
  if (ext) for (const e of children(expect(children(ext)[0], SEQ))) {
    const parts = children(expect(e, SEQ));
    if (oidOf(parts[0]) === '2.5.29.14') { const val = parts.at(-1)!; const inner = readDer(body(expect(val, OCT))); ski = body(expect(inner, OCT)); }
  }
  const subjectRaw = subject.bytes, issuerRaw = issuer.bytes;
  return { subject: nameToString(subject), issuer: nameToString(issuer), serial: hex(stripZeros(body(expect(serial, INT)))), notBefore: parseTime(nb), notAfter: parseTime(na), selfSigned: equal(subjectRaw, issuerRaw), raw: { issuer: issuerRaw, subject: subjectRaw, serial: stripZeros(body(serial)), spki: spki.bytes, ski } };
}

// ---------- CMS ----------
export interface SignerInfoParsed {
  digestOid: string; signatureOid: string; signatureParams?: Der; signature: Uint8Array;
  signedAttrs?: Uint8Array; messageDigest?: Uint8Array; signingTime?: Date; contentTypeOid?: string;
  issuer?: Uint8Array; serial?: Uint8Array; ski?: Uint8Array;
}
export interface CmsParsed { certificates: Uint8Array[]; signer: SignerInfoParsed; hasEmbeddedContent: boolean }

export function parseCms(contents: Uint8Array): CmsParsed {
  const info = expect(readDer(contents), SEQ);
  const [type, wrap] = children(info);
  if (oidOf(type) !== '1.2.840.113549.1.7.2') throw new Error('Not SignedData');
  const signedData = expect(children(expect(wrap, 0xa0))[0], SEQ);
  const parts = children(signedData);
  const encap = expect(parts[2], SEQ);
  const certificates: Uint8Array[] = [];
  let signerSet: Der | undefined;
  for (const p of parts.slice(3)) {
    if (p.tag === 0xa0) for (const c of children(p)) if (c.tag === SEQ) certificates.push(c.bytes);
    if (p.tag === SET) signerSet = p;
  }
  const signers = children(expect(signerSet, SET));
  if (signers.length !== 1) throw new Error(signers.length ? 'Several signers' : 'No signer');
  const si = children(expect(signers[0], SEQ));
  let i = 1;
  const sid = si[i++];
  const out: Partial<SignerInfoParsed> = {};
  if (sid.tag === SEQ) { const [iss, ser] = children(sid); out.issuer = iss.bytes; out.serial = stripZeros(body(expect(ser, INT))); }
  else if (sid.tag === 0x80) out.ski = body(sid);
  else throw new Error('Unknown signer identifier');
  out.digestOid = oidOf(children(expect(si[i++], SEQ))[0]);
  if (si[i]?.tag === 0xa0) {
    const attrs = si[i++];
    const setBytes = new Uint8Array(attrs.bytes); setBytes[0] = SET; // re-tag [0] IMPLICIT as SET for hashing
    out.signedAttrs = setBytes;
    for (const a of children(attrs)) {
      const [oid, vals] = children(expect(a, SEQ));
      const o = oidOf(oid), v = children(expect(vals, SET))[0];
      if (o === '1.2.840.113549.1.9.4') out.messageDigest = body(expect(v, OCT));
      else if (o === '1.2.840.113549.1.9.3') out.contentTypeOid = oidOf(v);
      else if (o === '1.2.840.113549.1.9.5') { try { out.signingTime = parseTime(v); } catch { /* ignore a malformed claimed time */ } }
    }
  }
  const sigAlg = children(expect(si[i++], SEQ));
  out.signatureOid = oidOf(sigAlg[0]); out.signatureParams = sigAlg[1];
  out.signature = body(expect(si[i++], OCT));
  return { certificates, signer: out as SignerInfoParsed, hasEmbeddedContent: children(encap).length > 1 };
}

// ---------- crypto ----------
const HASHES: Record<string, string> = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' };
const SIG_HASH: Record<string, string> = { '1.2.840.113549.1.1.5': 'SHA-1', '1.2.840.113549.1.1.11': 'SHA-256', '1.2.840.113549.1.1.12': 'SHA-384', '1.2.840.113549.1.1.13': 'SHA-512', '1.2.840.10045.4.1': 'SHA-1', '1.2.840.10045.4.3.2': 'SHA-256', '1.2.840.10045.4.3.3': 'SHA-384', '1.2.840.10045.4.3.4': 'SHA-512' };
const CURVES: Record<string, { name: string; size: number }> = { '1.2.840.10045.3.1.7': { name: 'P-256', size: 32 }, '1.3.132.0.34': { name: 'P-384', size: 48 }, '1.3.132.0.35': { name: 'P-521', size: 66 } };
const subtle = () => globalThis.crypto.subtle;
const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

async function digest(alg: string, data: Uint8Array) { return new Uint8Array(await subtle().digest(alg, buf(data))); }

function ecdsaDerToRaw(sig: Uint8Array, size: number): Uint8Array {
  const [r, s] = children(expect(readDer(sig), SEQ));
  const raw = new Uint8Array(size * 2);
  for (const [v, off] of [[r, 0], [s, size]] as const) {
    const b = stripZeros(body(expect(v, INT)));
    if (b.length > size) throw new Error('ECDSA component too long');
    raw.set(b, off + size - b.length);
  }
  return raw;
}

/** Throws 'unsupported' errors for algorithms that cannot be checked. */
async function verifySignature(spki: Uint8Array, signer: SignerInfoParsed, data: Uint8Array, hashName: string): Promise<boolean> {
  const spkiDer = expect(readDer(spki), SEQ);
  const [algId] = children(spkiDer);
  const [keyOid, keyParams] = children(expect(algId, SEQ));
  const key = oidOf(keyOid);
  if (key === '1.2.840.113549.1.1.1') {
    if (signer.signatureOid === '1.2.840.113549.1.1.10') {
      let salt = 20, hash = 'SHA-1';
      const params = signer.signatureParams;
      if (params && params.tag === SEQ) for (const p of children(params)) {
        if (p.tag === 0xa0) hash = HASHES[oidOf(children(expect(children(p)[0], SEQ))[0])] ?? hash;
        if (p.tag === 0xa2) salt = Number(body(expect(children(p)[0], INT)).reduce((a, b) => a * 256 + b, 0));
      }
      const k = await subtle().importKey('spki', buf(spki), { name: 'RSA-PSS', hash }, false, ['verify']);
      return subtle().verify({ name: 'RSA-PSS', saltLength: salt }, k, buf(signer.signature), buf(data));
    }
    const hash = SIG_HASH[signer.signatureOid] ?? hashName;
    const k = await subtle().importKey('spki', buf(spki), { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['verify']);
    return subtle().verify('RSASSA-PKCS1-v1_5', k, buf(signer.signature), buf(data));
  }
  if (key === '1.2.840.10045.2.1') {
    const curve = CURVES[oidOf(expect(keyParams, OID))];
    if (!curve) throw new Error('unsupported curve');
    const hash = SIG_HASH[signer.signatureOid] ?? hashName;
    const k = await subtle().importKey('spki', buf(spki), { name: 'ECDSA', namedCurve: curve.name }, false, ['verify']);
    return subtle().verify({ name: 'ECDSA', hash }, k, buf(ecdsaDerToRaw(signer.signature, curve.size)), buf(data));
  }
  throw new Error('unsupported key');
}

// ---------- PDF scanning ----------
export type SignatureStatus = 'valid' | 'invalid' | 'indeterminate';
export interface SignatureReport {
  index: number;
  fieldName?: string;
  status: SignatureStatus;
  /** machine-readable cause; the UI translates it */
  reason: 'ok' | 'digest-mismatch' | 'bad-signature' | 'malformed' | 'unsupported' | 'no-certificate' | 'unsigned-placeholder' | 'out-of-range';
  /** The signed ranges end exactly at the end of the file. false = bytes follow (incremental update or tampering). */
  coversWholeFile: boolean | null;
  modifiedAfterSigning: boolean;
  signer?: { subject: string; issuer: string; serial: string; notBefore: Date; notAfter: Date; selfSigned: boolean };
  signingTime?: Date;
  signedAt?: 'certificate-valid' | 'certificate-expired-or-not-yet-valid' | 'unknown';
  digestAlgorithm?: string;
  signatureAlgorithm?: string;
  /** Always false: no trust chain, revocation or trust-store validation is performed offline. */
  trustChainValidated: false;
}

const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(b.length, i + 8192))); return s; };

function findAll(bytes: Uint8Array, needle: string): number[] {
  const n = Array.from(needle, c => c.charCodeAt(0)), out: number[] = [];
  outer: for (let i = 0; i + n.length <= bytes.length; i++) {
    if (bytes[i] !== n[0]) continue;
    for (let j = 1; j < n.length; j++) if (bytes[i + j] !== n[j]) continue outer;
    out.push(i);
  }
  return out;
}

interface Candidate { range: number[] | null; offset: number; fieldName?: string }

/** Finds every /ByteRange in the file, including malformed ones. */
export function findSignatureCandidates(bytes: Uint8Array): Candidate[] {
  return findAll(bytes, '/ByteRange').map(offset => {
    const text = latin1(bytes.subarray(offset + 10, Math.min(bytes.length, offset + 200)));
    const m = /^\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text);
    // The field name is read from the enclosing object, scanning back to "obj".
    const before = latin1(bytes.subarray(Math.max(0, offset - 2000), offset));
    const objStart = Math.max(before.lastIndexOf(' obj'), 0);
    const after = latin1(bytes.subarray(offset, Math.min(bytes.length, offset + 4000)));
    const end = after.indexOf('endobj');
    const obj = before.slice(objStart) + (end >= 0 ? after.slice(0, end) : after);
    const fieldRe = /\/T\s*\(((?:\\.|[^\\)])*)\)/;
    let name = fieldRe.exec(obj)?.[1];
    // The usual layout: a field object with /T that references the signature dictionary through /V.
    const num = /(\d+)\s+\d+\s+obj\b(?![\s\S]*\bobj\b)/.exec(before)?.[1];
    if (!name && num) for (const at of findAll(bytes, `/V ${num} `)) {
      const w = latin1(bytes.subarray(Math.max(0, at - 600), Math.min(bytes.length, at + 600)));
      const hit = fieldRe.exec(w); if (hit) { name = hit[1]; break; }
    }
    return { range: m ? m.slice(1, 5).map(Number) : null, offset, fieldName: name };
  });
}

function extractContents(bytes: Uint8Array, range: number[]): Uint8Array | null {
  if (range.length !== 4) return null;
  const [, first, second] = range;
  if (!(second > first) || second > bytes.length) return null;
  const gap = bytes.subarray(first, second);
  if (gap.length < 2 || gap[0] !== 0x3c || gap[gap.length - 1] !== 0x3e) return null;
  let h = '';
  for (const c of gap.subarray(1, -1)) {
    if (c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0) continue;
    if (!((c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102))) return null;
    h += String.fromCharCode(c);
  }
  if (h.length % 2) return null;
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const bad = (index: number, reason: SignatureReport['reason'], extra: Partial<SignatureReport> = {}): SignatureReport =>
  ({ index, status: reason === 'digest-mismatch' || reason === 'bad-signature' ? 'invalid' : 'indeterminate', reason, coversWholeFile: null, modifiedAfterSigning: false, trustChainValidated: false, ...extra });

async function verifyOne(bytes: Uint8Array, c: Candidate, index: number): Promise<SignatureReport> {
  const fieldName = c.fieldName;
  if (!c.range) return bad(index, 'malformed', { fieldName });
  const contents = extractContents(bytes, c.range);
  if (!contents) return bad(index, 'malformed', { fieldName });
  if (!contents.some(b => b !== 0)) return bad(index, 'unsigned-placeholder', { fieldName });
  const checked = signatureRange(bytes, c.range, contents);
  if (!checked) return bad(index, 'out-of-range', { fieldName });
  const signed = new Uint8Array(c.range[1] + c.range[3]);
  signed.set(bytes.subarray(c.range[0], c.range[0] + c.range[1]), 0);
  signed.set(bytes.subarray(c.range[2], c.range[2] + c.range[3]), c.range[1]);
  const base: Partial<SignatureReport> = { fieldName, coversWholeFile: checked.coversFile, modifiedAfterSigning: !checked.coversFile };
  let cms: CmsParsed;
  try { cms = parseCms(contents); } catch { return bad(index, 'malformed', base); }
  const { signer } = cms;
  const hashName = HASHES[signer.digestOid];
  if (!hashName) return bad(index, 'unsupported', base);
  let cert: CertInfo | undefined;
  for (const raw of cms.certificates) {
    try {
      const info = parseCertificate(raw);
      const match = signer.serial ? equal(info.raw.issuer, signer.issuer!) && equal(info.raw.serial, signer.serial) : !!signer.ski && !!info.raw.ski && equal(info.raw.ski, signer.ski);
      if (match) { cert = info; break; }
    } catch { /* skip unparsable certificate */ }
  }
  if (!cert) return bad(index, 'no-certificate', base);
  const now = signer.signingTime ?? null;
  const details: Partial<SignatureReport> = {
    ...base, signer: { subject: cert.subject, issuer: cert.issuer, serial: cert.serial, notBefore: cert.notBefore, notAfter: cert.notAfter, selfSigned: cert.selfSigned },
    signingTime: signer.signingTime, digestAlgorithm: hashName, signatureAlgorithm: signer.signatureOid,
    signedAt: now ? (now >= cert.notBefore && now <= cert.notAfter ? 'certificate-valid' : 'certificate-expired-or-not-yet-valid') : 'unknown',
  };
  try {
    const actual = await digest(hashName, signed);
    let toVerify: Uint8Array;
    if (signer.signedAttrs) {
      if (!signer.messageDigest || signer.contentTypeOid !== '1.2.840.113549.1.7.1') return bad(index, 'malformed', details);
      if (!equal(actual, signer.messageDigest)) return bad(index, 'digest-mismatch', details);
      toVerify = signer.signedAttrs;
    } else {
      toVerify = signed; // signature directly over the content
    }
    const ok = await verifySignature(cert.raw.spki, signer, toVerify, hashName);
    if (!ok) return bad(index, signer.signedAttrs ? 'bad-signature' : 'digest-mismatch', details);
  } catch (e) {
    return bad(index, /unsupported/i.test(String((e as Error)?.message)) || (e as Error)?.name === 'NotSupportedError' ? 'unsupported' : 'malformed', details);
  }
  return { index, status: 'valid', reason: 'ok', coversWholeFile: checked.coversFile, modifiedAfterSigning: !checked.coversFile, trustChainValidated: false, ...details } as SignatureReport;
}

/** Verifies every signature found in a PDF. An empty list means no /ByteRange was found at all. */
export async function verifyPdfSignatures(bytes: Uint8Array): Promise<SignatureReport[]> {
  const out: SignatureReport[] = [];
  const candidates = findSignatureCandidates(bytes);
  for (const [i, c] of candidates.entries()) out.push(await verifyOne(bytes, c, i));
  return out;
}
