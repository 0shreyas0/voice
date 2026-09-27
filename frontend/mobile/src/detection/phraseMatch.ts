// On-device code/cancel word spotting, used only while the server is unreachable (the server's own
// phrase_match + fusion engine stay the authority). Pure: no I/O.
//
// Both texts are normalized like the server does (lower-case, apostrophes dropped, anything that is not
// a letter or digit becomes a space). A window of the phrase's word count, and one word fewer / more,
// slides over the transcript; a window matches when its normalized Levenshtein similarity to the phrase
// reaches the threshold.

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

/** 1 = identical, 0 = nothing in common. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

export function phraseInTranscript(phrase: string | null | undefined, transcript: string, threshold = 0.85): boolean {
  const target = normalize(phrase ?? '');
  const words = normalize(transcript).split(' ').filter(Boolean);
  if (!target || !words.length) return false;
  const n = target.split(' ').length;
  for (const size of new Set([Math.max(1, n - 1), n, n + 1])) {
    for (let start = 0; start + size <= words.length; start++) {
      if (similarity(words.slice(start, start + size).join(' '), target) >= threshold) return true;
    }
  }
  return false;
}
