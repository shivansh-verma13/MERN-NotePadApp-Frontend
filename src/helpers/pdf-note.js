import { anchorKey } from "./evidence.js";

export const SUMMARY_QUESTION = "Summarize the selected excerpts.";
export const MAX_NOTE_LENGTH = 20_000;

const pageHeading = /^\[PDF page (\d{1,4}) · ([^\r\n\]]{1,130})\]\n/gm;
const safeFileName = name => name.replace(/[\r\n\]]/g, " ").trim().slice(0, 120) || "PDF";
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

export function pdfPagesForNote(fileName, pages) {
  return pages.map(({ number, text }) => {
    const safeText = text.trim().replace(/^\[PDF (?:page |end\])/gm, " $&");
    return `[PDF page ${number} · ${safeFileName(fileName)}]\n${safeText}\n[PDF end]`;
  }).join("\n\n");
}

export function appendNoteText(content, added) {
  return content ? content + "\n\n" + added : added;
}

export function savedPdfPassages(draft) {
  if (!draft.noteId || draft.content !== draft.base.content) return [];
  const body = draft.base.content;
  return [...body.matchAll(pageHeading)].flatMap(match => {
    const start = match.index + match[0].length;
    const boundary = body.indexOf("\n[PDF end]", start);
    if (boundary < 0 || !body.slice(start, boundary).trim() || body.slice(start, boundary).includes("\n[PDF page ")) return [];
    const page = body.slice(start, boundary);
    let end = boundary;
    if (page.length > 1000) {
      end = start;
      for (const { index, segment } of sentences.segment(page)) {
        const sentence = segment.trimEnd();
        const sentenceEnd = index + sentence.length;
        if (sentenceEnd > 1000) break;
        if (/[.!?。！？]["'”’»）)\]]*$/u.test(sentence)) end = start + sentenceEnd;
      }
    }
    if (end <= start) return [];
    return [{
      noteId: draft.noteId, revision: draft.revision, start, end,
      quote: body.slice(start, end), title: `${match[2]} · page ${Number(match[1])}`,
      page: Number(match[1]), truncated: end < boundary,
    }];
  });
}

export function savedPdfContext(pins) {
  return JSON.stringify(pins.map(anchorKey));
}
