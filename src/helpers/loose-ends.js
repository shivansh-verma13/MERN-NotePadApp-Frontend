const boxLine = /^(?:[-*+]\s+)?(?:\[ ?\]|☐)\s*(.*)$/;
const todoLine = /^(?:[-*+]\s+)?(?:todo|to do)(?![\p{L}\p{N}])[\s:–-]*(.*)$/iu;
const closedLine = /^(?:[-*+]\s+)?(?:\[[xX✓]\]|☑|☒)/;
const question = /[?？]["'”’)\]]*$/;

const tidy = line => line.normalize("NFC").replace(/\s+/g, " ").trim();

function readLine(line) {
  if (closedLine.test(line)) return null;
  const todo = boxLine.exec(line) ?? todoLine.exec(line);
  if (todo) return todo[1] ? { text: todo[1], kind: "To do" } : null;
  return question.test(line) ? { text: line.replace(/^[-*+]\s+/, ""), kind: "Unanswered" } : null;
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// The key covers the note, the line and which repeat it is, so editing a line reopens it.
export function findLooseEnds(notes) {
  return Promise.all(notes.flatMap(note => {
    const repeats = new Map();
    return note.content.split("\n").flatMap(raw => {
      const line = tidy(raw);
      const item = readLine(line);
      if (!item) return [];
      const repeat = (repeats.get(line) ?? 0) + 1;
      repeats.set(line, repeat);
      return [sha256(JSON.stringify([note._id, line, repeat]))
        .then(key => ({ ...item, key, noteId: note._id, noteTitle: note.title }))];
    });
  }));
}
