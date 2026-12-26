// How Margin puts an answer into words: a calm assistant. Only the framing is added; the facts stay as checked.
const openers = ["Right, here it is.", "Okay, I found it.", "Alright, here’s what you have."];

// What is said aloud around an answer. The server keeps the same lines by the same ids
// (utils/voice-script.js) for the hosted voice; the browser voice reads them from here.
const phrases = {
  searching: [
    "Sure... um, give me a second, let me go through your notes.",
    "Okay... um, let me have a look through your notes.",
    "Sure thing... give me a moment with your notes.",
  ],
  lead: ["Okay, so... right, here it is.", "Alright... um, here's what I found.", "Right... so, here we go."],
  "not-found": [
    "Hmm... I had a good look, but I couldn't find that in your notes.",
    "Hmm... um, I did look, but I couldn't find that in your notes.",
  ],
};
const phrase = (kind, turn) => {
  const index = turn % phrases[kind].length;
  return { phrase: `${kind}-${index + 1}`, text: phrases[kind][index] };
};

/** The lines that may be needed out loud: what to say while looking, then when nothing is found. */
export const linesOutLoud = () => ["searching", "not-found"].flatMap(kind => phrases[kind].map((_, index) => phrase(kind, index)));

// About how fast the voice talks. Used only to guess how long a part will be.
const CHARS_PER_SECOND = 14;
export const secondsOf = part => part.text.length / CHARS_PER_SECOND;

let searches = 0;
/** A different line each time, so the wait never sounds the same twice running. */
export const searchingPart = () => phrase("searching", searches++);

export const notFound = "Hmm, I had a good look, but I couldn’t find that in your notes.";

export const opener = entry => openers[Math.max(0, (entry.id ?? 1) - 1) % openers.length];

/** Where the answer came from, said after it. */
export function closer(entry) {
  const titles = [...new Set(entry.sources.map(source => source.title.trim()).filter(Boolean))];
  if (!titles.length) return "";
  return titles.length === 1 ? `That’s from your note “${titles[0]}”.` : `That’s from ${titles.length} of your notes.`;
}

/** True when the sentence is the note's own line, word for word. */
export const quoted = (entry, sentence) =>
  sentence.sources.length === 1 && entry.sources[sentence.sources[0]].quote === sentence.text;

// Bullets, tick boxes and web addresses sound wrong when read out.
const forSpeech = text => {
  const clean = text.replace(/https?:\/\/\S+/g, "a link").replace(/^\s*(?:[-*•]|\[[ xX]?\])\s*/, "").trim();
  return /[.!?…।]["”’)]?$/.test(clean) ? clean : clean + ".";
};

// The same closing line the server writes, for when it has not sent one.
function spokenCloser(entry) {
  const titles = [...new Set(entry.sources.map(source => source.title.trim()).filter(Boolean))];
  if (!titles.length) return "";
  if (titles.length > 2) return `Yeah, that's from ${titles.length} of your notes.`;
  if (titles.length === 2) return forSpeech(`Yeah, that's from your notes, ${titles[0]}, and ${titles[1]}`);
  return forSpeech(`Yeah, that's from your note, ${titles[0]}`);
}

// Fillers live only in the framing lines; the facts are read as they are.
function answerParts(entry) {
  // The server's words carry the proof the hosted voice asks for.
  if (Array.isArray(entry.speech) && entry.speech.length
      && entry.speech.every(part => typeof part?.text === "string" && typeof part.ticket === "string")) return entry.speech;
  return [...entry.sentences.map(sentence => forSpeech(sentence.text)), spokenCloser(entry)].filter(Boolean).map(text => ({ text }));
}

/** What to say for one reply: each part is a fixed line or words from the answer. `lead` opens it with one of the lines. */
export function spokenParts(entry, { lead = true } = {}) {
  const turn = Math.max(0, (entry.id ?? 1) - 1);
  if (entry.status === "not-found") return [phrase("not-found", turn)];
  if (entry.status !== "answered") return [];
  return [...(lead ? [phrase("lead", turn)] : []), ...answerParts(entry)];
}
