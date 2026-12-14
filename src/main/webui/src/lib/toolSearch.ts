/** Match every query word against names, descriptions and aliases, ignoring accents. */
export function matchesTool(query: string, ...fields: string[]): boolean {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  const haystack = normalize(fields.join(' '));
  return words.every(word => haystack.includes(word));
}
