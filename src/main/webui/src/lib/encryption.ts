import { AppError } from './errors';

export interface Protection {
  enabled: boolean;
  password: string;
  confirm: string;
  owner: string;
  printing: boolean;
  copying: boolean;
  editing: boolean;
}

export const defaultProtection = (): Protection => ({ enabled: false, password: '', confirm: '', owner: '', printing: true, copying: true, editing: true });

export function validateProtection(p: Protection): void {
  if (!p.enabled) return;
  if (!p.password) throw new AppError(t => t.protection.required);
  if (p.password !== p.confirm) throw new AppError(t => t.protection.mismatch);
  if (new TextEncoder().encode(p.password).length > 127 || new TextEncoder().encode(p.owner).length > 127) throw new AppError(t => t.protection.tooLong);
  if (p.owner && p.owner === p.password) throw new AppError(t => t.protection.samePassword);
}

export async function protectPdf(bytes: Uint8Array, p: Protection): Promise<Uint8Array> {
  validateProtection(p);
  if (!p.enabled) return bytes;
  try {
    const lib = await import('@cantoo/pdf-lib');
    const { PDFDocument } = lib;
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    // A separate random owner password prevents the user password granting owner access.
    const owner = p.owner || Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
    doc.encrypt({ userPassword: p.password, ownerPassword: owner, algorithm: 'AES-256', permissions: {
      printing: p.printing ? 'highResolution' : false, copying: p.copying,
      modifying: p.editing, annotating: p.editing, fillingForms: p.editing, documentAssembly: p.editing,
      contentAccessibility: true,
    } });
    // The fork only encrypts streams. Its object-stream writer leaves page trees,
    // catalogs, pages, stream dictionaries, signatures, and nonzero generations
    // uncompressed, so their direct strings need the containing object's cipher.
    const { PDFArray, PDFDict, PDFStream, PDFString, PDFHexString, PDFInvalidObject,
      PDFCatalog, PDFPageTree, PDFPageLeaf, PDFName } = lib;
    const security = doc.context.security;
    if (!security) throw new Error('Missing PDF encryption');
    for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
      if (ref === doc.context.trailerInfo.Encrypt) continue;
      // Unknown raw objects cannot be safely inspected for plaintext strings.
      if (object instanceof PDFInvalidObject) throw new Error('Cannot safely encrypt invalid PDF object');
      const uncompressed = object instanceof PDFStream || object instanceof PDFCatalog ||
        object instanceof PDFPageTree || object instanceof PDFPageLeaf || ref.generationNumber !== 0 ||
        (object instanceof PDFDict && object.lookup(PDFName.of('Type')) === PDFName.of('Sig'));
      if (!uncompressed) continue;
      const encrypt = security.getEncryptFn(ref.objectNumber, ref.generationNumber);
      const visit = (value: import('@cantoo/pdf-lib').PDFObject): import('@cantoo/pdf-lib').PDFObject => {
        if (value instanceof PDFString || value instanceof PDFHexString) return PDFHexString.fromBytes(encrypt(value.asBytes()));
        if (value instanceof PDFStream) visit(value.dict);
        else if (value instanceof PDFDict) {
          for (const [key, child] of value.entries()) value.set(key, visit(child));
        } else if (value instanceof PDFArray) {
          for (let i = 0; i < value.size(); i++) value.set(i, visit(value.get(i)));
        }
        return value;
      };
      doc.context.assign(ref, visit(object));
    }
    return await doc.save({ useObjectStreams: true });
  } catch {
    throw new AppError(t => t.protection.failed);
  }
}
