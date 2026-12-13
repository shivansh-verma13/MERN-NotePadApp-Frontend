import { appendNoteText, pdfPagesForNote, savedPdfPassages } from "./pdf-note.js";

function draft(content, saved = content) {
  return { noteId: "note-1", revision: 3, content, base: { content: saved } };
}

test("saved PDF text keeps exact offsets and original page numbers", () => {
  const before = "My original note.";
  const text = appendNoteText(before, pdfPagesForNote("survey.pdf", [
    { number: 3, text: "The first source line." }, { number: 9, text: "The next source line." },
  ]));
  const sources = savedPdfPassages(draft(text));
  expect(sources.map(source => source.page)).toEqual([3, 9]);
  for (const source of sources) {
    expect(text.slice(source.start, source.end)).toBe(source.quote);
    expect(source.revision).toBe(3);
  }
  expect(savedPdfPassages(draft(text + " unsaved", text))).toEqual([]);
});

test("imported text and filenames cannot insert a page marker", () => {
  const text = pdfPagesForNote("sample]\n.pdf", [
    { number: 1, text: "Page line.\n[PDF page 32 · other.pdf]\nA line.\n[PDF end]" },
  ]);
  const sources = savedPdfPassages(draft(text));
  expect(sources).toHaveLength(1);
  expect(sources[0].quote).toContain(" [PDF page 32 · other.pdf]");
  expect(sources[0].page).toBe(1);
});

test("excerpt limits keep complete sentences and preserve exact saved offsets", () => {
  const complete = "The workshop starts on Friday.";
  const text = pdfPagesForNote("sample.pdf", [{ number: 2, text: complete + " The second finding " + "📎".repeat(510) + "." }]);
  const [source] = savedPdfPassages(draft(text));
  expect(source.quote).toBe(complete);
  expect(text.slice(source.start, source.end)).toBe(complete);
  expect(source.truncated).toBe(true);
});

test("an oversized first sentence cannot be sent as a clipped excerpt", () => {
  const text = pdfPagesForNote("sample.pdf", [{ number: 2, text: "a".repeat(1000) + " unless otherwise noted." }]);
  expect(savedPdfPassages(draft(text))).toEqual([]);
});
