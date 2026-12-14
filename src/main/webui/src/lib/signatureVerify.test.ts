import { describe, expect, it } from 'vitest';
import { appendAfterSigning, makeSignedPdf, tamperPdf } from '../../e2e/fixtures/signedPdf.mjs';
import { findSignatureCandidates, parseCertificate, verifyPdfSignatures } from './signatureVerify';

describe('digital signature verification', () => {
  it.each(['rsa', 'ec'] as const)('verifies an untouched %s signature and reads the signer', async algorithm => {
    const { pdf, certificate } = makeSignedPdf({ algorithm, commonName: 'Ana Teste', organization: 'Test CA' });
    const [r] = await verifyPdfSignatures(pdf);
    expect(r.status).toBe('valid');
    expect(r.reason).toBe('ok');
    expect(r.coversWholeFile).toBe(true);
    expect(r.modifiedAfterSigning).toBe(false);
    expect(r.fieldName).toBe('Signature1');
    expect(r.signer).toMatchObject({ subject: 'O=Test CA, CN=Ana Teste', issuer: 'O=Test CA, CN=Ana Teste', selfSigned: true });
    expect(r.signer!.notBefore.toISOString()).toBe('2024-01-01T00:00:00.000Z');
    expect(r.signingTime?.toISOString()).toBe('2025-01-01T00:00:00.000Z');
    expect(r.signedAt).toBe('certificate-valid');
    expect(r.digestAlgorithm).toBe('SHA-256');
    expect(r.trustChainValidated).toBe(false);
    expect(parseCertificate(certificate).serial).toBe('012345');
  });
  it('reports a tampered copy as invalid', async () => {
    const { pdf } = makeSignedPdf();
    const [r] = await verifyPdfSignatures(tamperPdf(pdf));
    expect(r.status).toBe('invalid');
    expect(r.reason).toBe('digest-mismatch');
    expect(r.signer?.subject).toContain('Ana Teste');
  });
  it('reports content appended after signing as a modification, with the signature itself intact', async () => {
    const { pdf } = makeSignedPdf();
    const [r] = await verifyPdfSignatures(appendAfterSigning(pdf));
    expect(r.status).toBe('valid');
    expect(r.coversWholeFile).toBe(false);
    expect(r.modifiedAfterSigning).toBe(true);
  });
  it('rejects a signature whose cryptographic value was altered', async () => {
    const { pdf } = makeSignedPdf();
    const copy = new Uint8Array(pdf);
    const text = Buffer.from(copy).toString('latin1');
    const at = text.indexOf('<3082') + 1;
    // flip a nibble inside the signature value near the end of the non-zero hex
    const end = text.indexOf('0000000000', at);
    copy[end - 3] = copy[end - 3] === 0x41 ? 0x42 : 0x41;
    const [r] = await verifyPdfSignatures(copy);
    expect(r.status).not.toBe('valid');
  });
  it('flags certificate validity outside the claimed signing time', async () => {
    const { pdf } = makeSignedPdf({ notBefore: new Date('2020-01-01T00:00:00Z'), notAfter: new Date('2021-01-01T00:00:00Z') });
    const [r] = await verifyPdfSignatures(pdf);
    expect(r.status).toBe('valid');
    expect(r.signedAt).toBe('certificate-expired-or-not-yet-valid');
  });
  it('is indeterminate for unsigned placeholders and malformed ByteRange', async () => {
    const { pdf } = makeSignedPdf();
    const text = Buffer.from(pdf).toString('latin1');
    const broken = Buffer.from(text.replace(/\/ByteRange\[[^\]]*\]/, '/ByteRange[1 2 3]'), 'latin1');
    expect((await verifyPdfSignatures(new Uint8Array(broken)))[0].reason).toBe('malformed');
    const blank = Buffer.from(text.replace(/<3082[0-9A-F]*>/, m => `<${'0'.repeat(m.length - 2)}>`), 'latin1');
    expect((await verifyPdfSignatures(new Uint8Array(blank)))[0]).toMatchObject({ status: 'indeterminate', reason: 'unsigned-placeholder' });
  });
  it('finds nothing in a PDF without signatures', async () => {
    const plain = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');
    expect(findSignatureCandidates(plain)).toEqual([]);
    expect(await verifyPdfSignatures(plain)).toEqual([]);
  });
  it('handles garbage Contents without throwing', async () => {
    const { pdf } = makeSignedPdf();
    const text = Buffer.from(pdf).toString('latin1');
    const junk = Buffer.from(text.replace(/<3082[0-9A-F]*>/, m => `<${'AB'.repeat((m.length - 2) / 2)}>`), 'latin1');
    expect((await verifyPdfSignatures(new Uint8Array(junk)))[0].status).toBe('indeterminate');
  });
});
