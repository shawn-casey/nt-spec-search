// Tiny localStorage wrapper. Storage can be missing or blocked, so every call
// is wrapped and falls back to in-memory values.

const KEY = 'ntss.v1';

interface Saved {
  marks?: Record<string, number>; // first use of a feature, e.g. "sales:specs" -> time
}

const fallback: Saved = {};

function read(): Saved {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

function write(s: Saved) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    Object.assign(fallback, s);
  }
}

export function mark(key: string) {
  const s = read();
  s.marks = s.marks ?? {};
  if (!s.marks[key]) {
    s.marks[key] = Date.now();
    write(s);
  }
}
