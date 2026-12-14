/** Validate that the unsigned gap is exactly a hexadecimal PDF Contents string.
 * This is only a structural check, not signature verification. */
export function signatureRange(bytes: Uint8Array, range: readonly number[], contents: Uint8Array): { signedEnd: number; coversFile: boolean } | null {
  if (range.length !== 4 || range.some(n => !Number.isSafeInteger(n) || n < 0)) return null;
  const [start, firstLength, secondStart, secondLength] = range;
  const end = secondStart + secondLength;
  if (start !== 0 || firstLength === 0 || secondStart <= firstLength || !Number.isSafeInteger(end) || end > bytes.length) return null;
  const gap = bytes.subarray(firstLength, secondStart);
  if (gap.length < 2 || gap[0] !== 0x3c || gap[gap.length - 1] !== 0x3e) return null;
  let hex = '';
  for (const c of gap.subarray(1, -1)) {
    if (c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32) continue;
    if (!((c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102))) return null;
    hex += String.fromCharCode(c);
  }
  if (hex.length % 2 || hex.length !== contents.length * 2) return null;
  for (let i = 0; i < contents.length; i++) if (parseInt(hex.slice(i * 2, i * 2 + 2), 16) !== contents[i]) return null;
  return { signedEnd: end, coversFile: end === bytes.length };
}
