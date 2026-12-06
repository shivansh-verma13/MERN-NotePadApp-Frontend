import { anchorKey, findEvidence, paragraphs, sourceStatus } from "./evidence";

function note(_id, content, revision = 2) {
  return { _id, title: _id, content, revision };
}

const notebook = [
  note("interviews", "Five customers volunteered for the pilot."),
  note("staffing", "The pilot has no onboarding lead yet."),
  note("budget", "Finance approved a budget ceiling for hosting."),
  note("rollout", "The canary rollout needs error monitoring."),
  note("legal", "Legal asked about consent and retention."),
  note("scheduling", "The rehearsal moved to Thursday morning."),
  note("support", "Support needs weekend coverage for tickets."),
  note("accessibility", "Keyboard focus must follow the reading order."),
  note("delivery", "Packaging depends on warehouse capacity."),
  note("metrics", "Track conversion after the registration form."),
  note("ambiguous", "The pilot light in the warehouse went out."),
  note("paraphrase", "Initial volunteers agreed to participate in the trial."),
];

test.each([
  ["customers volunteered pilot", "interviews"],
  ["pilot onboarding lead", "staffing"],
  ["approved budget hosting", "budget"],
  ["canary error monitoring", "rollout"],
  ["legal consent retention", "legal"],
  ["rehearsal Thursday", "scheduling"],
  ["weekend tickets", "support"],
  ["keyboard reading order", "accessibility"],
  ["packaging warehouse capacity", "delivery"],
  ["conversion registration", "metrics"],
])("the labeled source for %s appears in the top three", (query, expected) => {
  const hits = findEvidence(notebook, { selectedIds: notebook.map(n => n._id), query });
  expect(hits.slice(0, 3).map(hit => hit.noteId)).toContain(expected);
});

test.each(["satellite orbit", "concurrency locks"])("no-overlap prompt %s abstains", query => {
  expect(findEvidence(notebook, { selectedIds: notebook.map(n => n._id), query })).toEqual([]);
});

test("respects selection, excludes the starting note, caps results and ties by ID", () => {
  const notes = ["9", "8", "7", "6", "5", "4", "3", "2", "1"].map(id => note(id, "pilot"));
  const results = findEvidence(notes, { sourceId: "2", selectedIds: notes.slice(0, 8).map(n => n._id), query: "pilot" });
  expect(results.map(result => result.noteId)).toEqual(["3", "4", "5", "6", "7"]);
});

test("exact offsets and highlights survive repeated phrases, emojis, CRLF, and decomposed characters", () => {
  const text = "🍵 Cafe\u0301 one\r\n\r\n🍵 Cafe\u0301 one with pilot confirmation!";
  const original = note("diary", text);
  const [result] = findEvidence([original], { selectedIds: ["diary"], query: "Café pilot" });
  expect(paragraphs(text)).toHaveLength(2);
  expect(result.start).toBe(text.lastIndexOf("🍵"));
  expect(result.quote).toBe("🍵 Cafe\u0301 one with pilot confirmation!");
  expect(text.slice(result.start, result.end)).toBe(result.quote);
  expect(result.highlights.map(({ start, end }) => result.quote.slice(start, end))).toEqual(["Cafe\u0301", "pilot"]);
  expect(sourceStatus(result, original)).toBe("current");
  expect(sourceStatus(result, { ...original, revision: 3 })).toBe("changed");
  expect(sourceStatus(result, { ...original, content: text.replace("pilot", "trial") })).toBe("changed");
  expect(sourceStatus(result, { ...original, _id: "different" })).toBe("unavailable");
  expect(sourceStatus(result, null)).toBe("unavailable");
  expect(anchorKey(result)).not.toBe(anchorKey({ ...result, noteId: "different" }));
});

test("legacy revisions verify the original body even when the quoted span stayed equal", () => {
  const legacy = { _id: "legacy", title: "Diary", content: "pilot.\n\nUnrelated note." };
  const [result] = findEvidence([legacy], { selectedIds: ["legacy"], query: "pilot" });
  expect(sourceStatus(result, { ...legacy })).toBe("current");
  expect(sourceStatus(result, { ...legacy, content: "pilot.\n\nSomething changed." })).toBe("changed");
  expect(sourceStatus(result, { ...legacy, revision: 0 })).toBe("changed");
});

test("the earliest equally ranked excerpt preserves repeated hits and its original punctuation", () => {
  const text = "Pilot, pilot — expected café.\r\n\r\nCafé pilot confirmed.";
  const [hit] = findEvidence([note("plan", text)], { selectedIds: ["plan"], query: "pilot cafe\u0301" });
  expect(hit.quote).toBe("Pilot, pilot — expected café.");
  expect(text.slice(hit.start, hit.end)).toBe(hit.quote);
  expect(hit.terms).toEqual(["pilot", "café"]);
  expect(hit.highlights.map(({ start, end }) => hit.quote.slice(start, end))).toEqual(["Pilot", "pilot", "café"]);
});

test("a missing term still finds the strongest later excerpt after many unique tokens", () => {
  const words = Array.from({ length: 2400 }, (_, index) => "entry" + index);
  const text = "Pilot only.\n\n" + words.join(" ") + "\n\nPilot and ＢＵＤＧＥＴ confirmed.";
  const [hit] = findEvidence([note("research", text)], {
    selectedIds: ["research"], query: "pilot budget staffing",
  });
  expect(hit.quote).toBe("Pilot and ＢＵＤＧＥＴ confirmed.");
  expect(hit.start).toBe(text.lastIndexOf("Pilot"));
  expect(hit.terms).toEqual(["pilot", "budget"]);
  expect(hit.highlights.map(({ start, end }) => hit.quote.slice(start, end))).toEqual(["Pilot", "ＢＵＤＧＥＴ"]);
});
