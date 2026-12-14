// The generated _headers files contain a single /* policy.
export function parseHeaders(text) {
  return Object.fromEntries(text.split('\n').filter(line => /^\s+[^:]+:/.test(line)).map(line => {
    const i = line.indexOf(':');
    return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  }));
}
