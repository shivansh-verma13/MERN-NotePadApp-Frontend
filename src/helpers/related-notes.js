// Runs entirely in the browser: nothing here makes a request.
const MIN_SCORE = 1.2;
const MIN_SHARED = 2;
const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;
const common = new Set(("a about after again all also am an and any are as at be because been before being but by can could " +
  "did do does done for from get got had has have he her here him his how i if in into is it its just me more most my " +
  "need new no not now of off on one only or other our out over please should so some still than that the their them " +
  "then there these they thing this those through to today tomorrow too up us very want was we week well were what when " +
  "where which while who why will with would you your note notes " +
  "और का की के को से में है हैं था थे पर यह वह भी नहीं एक कि लिए तो ही").split(" "));
const cache = new WeakMap();

export function wordStem(word) {
  const lower = word.normalize("NFC").toLowerCase();
  return /^[a-z]{4,}s$/.test(lower) && !lower.endsWith("ss") ? lower.slice(0, -1) : lower;
}

function terms(text) {
  const found = new Set();
  for (const [word] of text.matchAll(wordPattern)) {
    const lower = word.toLowerCase();
    if (lower.length > 2 && !common.has(lower)) found.add(wordStem(lower));
  }
  return found;
}

function noteTerms(note) {
  let found = cache.get(note);
  if (!found) cache.set(note, found = terms(note.title + "\n" + note.content));
  return found;
}

/** The line of the note with the most shared words. */
function bestLine(content, shared) {
  let best = "";
  let count = 0;
  for (const line of content.split("\n")) {
    const hits = [...terms(line)].filter(word => shared.has(word)).length;
    if (hits > count) {
      best = line.trim();
      count = hits;
    }
  }
  if (best.length <= 220) return best;
  const hit = [...best.matchAll(wordPattern)].find(([word]) => shared.has(wordStem(word)));
  const start = Math.max(0, (hit?.index ?? 0) - 60);
  return (start ? "…" : "") + best.slice(start, start + 200) + "…";
}

/** Returns the one older note closest to the paragraph, or null. */
export function relatedNote(paragraph, notes, noteId) {
  const wanted = terms(paragraph);
  if (wanted.size < MIN_SHARED) return null;
  const seen = new Map();
  for (const note of notes) {
    for (const word of noteTerms(note)) if (wanted.has(word)) seen.set(word, (seen.get(word) ?? 0) + 1);
  }
  const uncommonLimit = Math.max(2, Math.ceil(notes.length * 0.2));
  let best = null;
  for (const note of notes) {
    // Note IDs begin with their creation time, so a smaller ID is an older note.
    if (noteId && note._id >= noteId) continue;
    const words = noteTerms(note);
    const shared = new Set([...wanted].filter(word => words.has(word) && seen.get(word) <= uncommonLimit));
    if (shared.size < MIN_SHARED) continue;
    let score = 0;
    for (const word of shared) score += Math.log(1 + notes.length / seen.get(word));
    // Long notes share words by chance.
    score /= 1 + 0.2 * Math.max(0, Math.log(words.size / 200));
    if (score >= MIN_SCORE && (!best || score > best.score)) best = { note, score, shared };
  }
  return best && { id: best.note._id, shared: best.shared, line: bestLine(best.note.content, best.shared) };
}

/** The line that differs between two versions of a note body. */
export function editedParagraph(before, after) {
  let index = 0;
  while (index < after.length && before[index] === after[index]) index++;
  // Pressing Enter at the end of a line still counts as that line.
  if (after[index] === "\n" && index > 0) index--;
  const start = after.lastIndexOf("\n", index - 1) + 1;
  const end = after.indexOf("\n", index);
  return after.slice(start, end < 0 ? after.length : end);
}
