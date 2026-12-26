import { expect, test as base } from "@playwright/test";
import { startSlowSound } from "./slow-sound.mjs";
import { toneWav } from "./wav.mjs";

export { expect };

export const QUOTE = "Lock-in is 11 months.";
export const FACT = "The lock-in is 11 months.";
export const CLOSING = "Yeah, that's from your note, Flat visit.";
const source = { noteId: "a".repeat(24), title: "Flat visit", revision: 1, start: 0, end: QUOTE.length, quote: QUOTE };
export const ANSWER = {
  status: "answered", sentences: [{ text: FACT, sources: [0] }], sources: [source], used: 1, limit: 20,
  speech: [{ text: FACT, ticket: "made-up-ticket-1" }, { text: CLOSING, ticket: "made-up-ticket-2" }],
};

const notes = () => [
  { _id: "a".repeat(24), title: "Flat visit", content: QUOTE, revision: 1 },
  { _id: "b".repeat(24), title: "Groceries", content: "Rice, dal and tea.", revision: 1 },
];
const feature = on => ({ on, version: 1, used: 0, limit: 20 });

/** The pretend server. Tests change what it says before opening a page. */
function world() {
  return {
    signedIn: true,
    // Statuses the session check answers with before it works.
    authFailures: [],
    notes: notes(),
    features: { ask: feature(true), tidy: feature(true), photo: feature(true) },
    voiceOn: true,
    answer: ANSWER,
    // How each speak request is answered: how long it takes and with what status, or with
    // `slowly`, an MP3 of so many `seconds` that sends a quarter of a second `every` so many ms.
    speak: () => ({ delay: 0, status: 200 }),
    calls: [],
    spoken: [],
    unknown: [],
  };
}

async function answer(state, route) {
  const request = route.request();
  const method = request.method();
  const path = new URL(request.url()).pathname.slice("/notepad".length);
  const body = () => request.postDataJSON();
  const json = (value, status = 200) => route.fulfill({ status, json: value });
  state.calls.push(method + " " + path);

  if (path === "/user/auth") {
    if (state.authFailures.length) return json({}, state.authFailures.shift());
    return state.signedIn ? json({ name: "Test Person" }) : json({ message: "Sign in" }, 401);
  }
  if (!state.signedIn) return json({ message: "Sign in" }, 401);
  if (path === "/notes/all-notes") return json({ userNotes: state.notes });
  if (path === "/notes/newNote") {
    const { title, content } = body();
    const note = { _id: String(state.notes.length + 1).padStart(24, "c"), title, content, revision: 0 };
    state.notes.push(note);
    return json({ note }, 201);
  }
  if (path === "/notes/updateNote") {
    const { noteID, content } = body();
    const note = state.notes.find(item => item._id === noteID);
    Object.assign(note, { content, revision: note.revision + 1 });
    return json({ note });
  }
  if (path.startsWith("/notes/deleteNote/")) {
    const id = path.split("/").at(-1);
    state.notes = state.notes.filter(note => note._id !== id);
    return json({ deleted: id });
  }
  if (path === "/loose-ends/done") return json({ done: [] });
  if (path === "/ai/settings") return json({ available: true, features: state.features, resetsAt: new Date(Date.now() + 3600000).toISOString() });
  if (path === "/ai/voice") return json({ available: true, on: state.voiceOn, version: 1, phrases: "test-lines" });
  if (path === "/ai/ask") {
    state.question = body().question;
    state.askedAt = Date.now();
    if (state.askTakes) await new Promise(resolve => setTimeout(resolve, state.askTakes));
    return json(state.answer);
  }
  if (path === "/ai/voice/speak") {
    const asked = body();
    const said = asked.phrase ?? asked.text;
    state.spoken.push(said);
    const { delay, status, slowly } = state.speak(asked);
    if (slowly) return route.continue({ url: state.slowSound.address(said, slowly) });
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (status !== 200) return json({ status: "unavailable" }, status);
    return route.fulfill({ status: 200, contentType: "audio/wav", body: toneWav() });
  }
  if (path === "/ai/tidy") return json({ status: "tidied", title: "Shopping", body: "Buy milk and bread." });
  if (path === "/ai/dictate") {
    state.recording = request.postDataBuffer();
    return json({ status: "heard", text: "buy milk and bread", used: 1 });
  }
  state.unknown.push(method + " " + path);
  return json({ message: "Not found" }, 404);
}

// Stands in for the parts of the browser that would use the network or need a
// person: speech recognition and the device's own voice. Clips that really play
// are noted.
function fakes() {
  window.__said = [];
  window.__played = 0;
  // When each clip was first heard, and when the last word was.
  window.__heard = [];
  window.__wordsAt = 0;
  window.__words = "how long is the lock-in";
  class Recognition {
    start() {
      this.timer = setTimeout(() => {
        window.__wordsAt = Date.now();
        this.onresult?.({ results: [Object.assign([{ transcript: window.__words }], { isFinal: true })] });
      }, 600);
    }
    stop() {
      clearTimeout(this.timer);
      setTimeout(() => this.onend?.(), 0);
    }
    abort() { clearTimeout(this.timer); }
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = Recognition;
  const voice = { localService: true, default: true, lang: "en-US", name: "Device" };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
    getVoices: () => [voice],
    cancel() {},
    addEventListener() {},
    removeEventListener() {},
    speak(utterance) {
      if (utterance.text) window.__said.push(utterance.text);
      setTimeout(() => utterance.onend?.(), 10);
    },
  } });
  window.SpeechSynthesisUtterance = function Utterance(text) { this.text = text; };
  const play = window.HTMLMediaElement.prototype.play;
  const watched = new WeakSet();
  window.HTMLMediaElement.prototype.play = function () {
    if (!watched.has(this)) {
      watched.add(this);
      // The tenth of a second of silence that unlocks a phone is not counted.
      let heard;
      this.addEventListener("playing", () => {
        if (this.duration > 0.15 && heard !== this.src) window.__heard.push(Date.now());
        heard = this.src;
      });
      this.addEventListener("ended", () => { if (this.duration > 0.15) window.__played += 1; });
    }
    return play.call(this);
  };
}

export const test = base.extend({
  // Automatic, so a test that does not look at it is mocked all the same.
  api: [async ({ context }, use) => {
    const state = world();
    const problems = [];
    state.slowSound = await startSlowSound();
    // Nothing leaves this machine.
    await context.route(url => url.hostname !== "127.0.0.1" && !["blob:", "data:"].includes(url.protocol), route => route.abort());
    await context.route(url => url.hostname === "127.0.0.1" && url.pathname.startsWith("/notepad/"), route => answer(state, route));
    await context.addInitScript(fakes);
    context.on("weberror", error => problems.push(error.error().message));
    await use(state);
    await state.slowSound.close();
    expect(problems, "errors thrown by the page").toEqual([]);
    expect(state.unknown, "requests the test did not expect").toEqual([]);
  }, { auto: true }],
});

export const nav = page => page.getByRole("navigation", { name: "Workspace" });
export const said = page => page.evaluate(() => window.__said);
export const played = page => page.evaluate(() => window.__played);

export async function openNotes(page) {
  await page.goto("/notes");
  await expect(page.getByRole("searchbox", { name: "Search notes" })).toBeVisible();
}

export async function openAsk(page) {
  await openNotes(page);
  await nav(page).getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("textbox", { name: "Ask Margin about your notes" })).toBeVisible();
}
