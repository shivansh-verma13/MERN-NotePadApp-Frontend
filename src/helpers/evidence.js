const stopWords = new Set("a about an and are as at be been but by can could did do does for from had has have how in is it its may me of on or our should so that the their them there these they this to us was we were what when where which who will with would you your".split(" "));
const tokenPattern = /[\p{L}\p{M}\p{N}]+/gu;
const normalize = token => token.normalize("NFKC").toLowerCase();

export function paragraphs(body) {
  const passages = [];
  let start = 0;
  const append = end => {
    const quote = body.slice(start, end);
    if (quote.trim()) passages.push({ start, end, quote });
  };
  for (const separator of body.matchAll(/(?:\r\n|\n|\r(?!\n))(?:[^\S\r\n]*(?:\r\n|\n|\r(?!\n)))+/g)) {
    append(separator.index);
    start = separator.index + separator[0].length;
  }
  append(body.length);
  return passages;
}

function revisionOf(note) {
  return Number.isSafeInteger(note.revision) && note.revision >= 0 ? note.revision : null;
}

export function anchorKey({ noteId, revision, start, end, quote }) {
  return JSON.stringify([noteId, revision, start, end, quote]);
}

export function sourceStatus(anchor, note) {
  if (!note || note._id !== anchor.noteId) return "unavailable";
  if (typeof note.content !== "string" || revisionOf(note) !== anchor.revision ||
      (anchor.revision === null && anchor.legacyBody !== note.content) ||
      note.content.slice(anchor.start, anchor.end) !== anchor.quote) return "changed";
  return "current";
}

function lookupTerms(terms) {
  // Reuse token normalization during this search only. A varied notebook cannot grow this cache without bound.
  const cache = new Map();
  return token => {
    const cached = cache.get(token);
    if (cached !== undefined) return cached;
    const normalized = normalize(token);
    const found = terms.has(normalized) ? normalized : "";
    if (cache.size < 2048) cache.set(token, found);
    return found;
  };
}

function bestWindow(body, termCount, matchingTerm) {
  let best = null;
  for (const passage of paragraphs(body)) {
    let start = passage.start;
    let end = start;
    const matched = new Set();
    const consider = () => {
      if (matched.size && (!best || matched.size > best.score)) best = { start, end, score: matched.size };
    };
    for (const match of passage.quote.matchAll(tokenPattern)) {
      const offset = passage.start + match.index;
      if (offset - start >= 320) {
        consider();
        // Later ties would keep the existing result, so a perfect window need not scan the rest of this note.
        if (best?.score === termCount) return best;
        start = offset;
        matched.clear();
      }
      const token = match[0];
      // Ignore unusually long tokens without splitting characters at excerpt edges.
      if (token.length > 80) continue;
      end = offset + token.length;
      const term = matchingTerm(token);
      if (term) matched.add(term);
    }
    if (end && passage.end - end <= 8) end = passage.end;
    consider();
    if (best?.score === termCount) break;
  }
  return best;
}

function evidenceFromNote(note, termCount, matchingTerm) {
  const best = bestWindow(note.content, termCount, matchingTerm);
  if (!best) return null;

  // Build highlights once, from the original text of the winning window.
  const { start, end } = best;
  const quote = note.content.slice(start, end);
  const terms = new Set();
  const highlights = [];
  for (const match of quote.matchAll(tokenPattern)) {
    const token = match[0];
    if (token.length > 80) continue;
    const term = matchingTerm(token);
    if (!term) continue;
    terms.add(term);
    highlights.push({ start: match.index, end: match.index + token.length });
  }
  const revision = revisionOf(note);
  return {
    noteId: note._id,
    title: note.title,
    revision,
    legacyBody: revision === null ? note.content : null,
    start,
    end,
    quote,
    terms: [...terms],
    highlights,
  };
}

export function findEvidence(notes, { sourceId, selectedIds, query }) {
  const terms = new Set(
    Array.from(query.matchAll(tokenPattern), match => normalize(match[0]))
      .filter(term => term.length > 1 && term.length <= 80 && !stopWords.has(term))
      .slice(0, 32)
  );
  if (!terms.size) return [];
  const selected = new Set(selectedIds);
  const matchingTerm = lookupTerms(terms);
  return notes
    .filter(note => note._id !== sourceId && selected.has(note._id))
    .map(note => evidenceFromNote(note, terms.size, matchingTerm))
    .filter(Boolean)
    .sort((a, b) => b.terms.length - a.terms.length || (a.noteId < b.noteId ? -1 : a.noteId > b.noteId ? 1 : 0))
    .slice(0, 5);
}
