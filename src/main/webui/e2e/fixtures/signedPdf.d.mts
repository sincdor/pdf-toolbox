export function makeSignedPdf(o?: { algorithm?: 'rsa' | 'ec'; commonName?: string; organization?: string; notBefore?: Date; notAfter?: Date; text?: string }): { pdf: Uint8Array; certificate: Uint8Array; text: string };
export function tamperPdf(pdf: Uint8Array, from?: string, to?: string): Uint8Array;
export function appendAfterSigning(pdf: Uint8Array): Uint8Array;
