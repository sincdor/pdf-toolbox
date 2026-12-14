/** Split text at sentence boundaries, falling back to bounded pieces for long sentences. */
export function translationChunks(text: string, maxLength = 1000): string[] {
  if (!Number.isInteger(maxLength) || maxLength < 1) throw new RangeError('Invalid chunk length');
  if (!text) return [];
  // Slice at boundaries instead of matching sentence contents: a matcher that
  // skips an unrecognized character can silently drop everything before it.
  const sentences: string[] = [];
  const boundaries = /[.!?]+(?=\s|$)|\n+/gu;
  let start = 0;
  for (const boundary of text.matchAll(boundaries)) {
    const end = boundary.index + boundary[0].length;
    sentences.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) sentences.push(text.slice(start));
  const chunks: string[] = [];
  let pending = '';
  for (const sentence of sentences) {
    let rest = sentence;
    while (rest.length) {
      const space = maxLength - pending.length;
      if (!space) { chunks.push(pending); pending = ''; continue; }
      if (rest.length <= space) { pending += rest; break; }
      if (pending) { chunks.push(pending); pending = ''; continue; }
      // Avoid splitting a surrogate pair when a long sentence has no boundary.
      let cut = maxLength;
      if (cut < rest.length && cut > 1 && /[\uD800-\uDBFF]/u.test(rest[cut - 1]) && /[\uDC00-\uDFFF]/u.test(rest[cut])) cut--;
      chunks.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
  }
  if (pending) chunks.push(pending);
  return chunks;
}

/** Verify model bytes before storing them; digest is injectable for node tests. */
export async function verifyTranslationHash(bytes: BufferSource, expected: string, digest: (data: BufferSource) => Promise<ArrayBuffer> = data => crypto.subtle.digest('SHA-256', data)): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(expected)) return false;
  const hash = new Uint8Array(await digest(bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('') === expected.toLowerCase();
}
