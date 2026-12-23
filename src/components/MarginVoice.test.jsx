import { vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import { useAuth } from "../context/AuthContext";
import {
  askMargin, getAllUserNotes, getMarginSettings, getMarginVoice, setMarginFeature, setMarginVoice, speakMargin,
} from "../helpers/api-communicators";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../helpers/api-communicators", () => ({
  getAllUserNotes: vi.fn(), getResearchCapability: vi.fn(), createNote: vi.fn(), deleteUserNote: vi.fn(), updateUserNote: vi.fn(),
  getMarginSettings: vi.fn(), setMarginFeature: vi.fn(), askMargin: vi.fn(), tidyWords: vi.fn(), readNotePhoto: vi.fn(),
  getMarginVoice: vi.fn(), setMarginVoice: vi.fn(), speakMargin: vi.fn(),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => () => {}, useLocation: () => ({ search: "" }), useBlocker: () => ({ state: "unblocked" }),
}));

const quote = "Lock-in is 11 months.";
const notes = [{ _id: "flat", title: "Flat visit", content: quote, revision: 2 }];
const source = { noteId: "flat", title: "Flat visit", revision: 2, start: 0, end: quote.length, quote };
const fact = "The lock-in is 11 months.";
const closing = "Yeah, that's from your note, Flat visit.";
const answered = {
  status: "answered", sentences: [{ text: fact, sources: [0] }], sources: [source], used: 4, limit: 20,
  speech: [{ text: fact, ticket: "ticket-fact" }, { text: closing, ticket: "ticket-closing" }],
};
const feature = on => ({ on, version: 1, used: 0, limit: 20 });
const settings = { available: true, features: { ask: feature(true), tidy: feature(true), photo: feature(true) }, resetsAt: "2026-12-24T00:00:00.000Z" };
const voiceSettings = on => ({ available: true, on, version: 1 });

// The hosted voice and the browser's voice, both faked: what was played, in order.
let heard;
let audio;
let blocked;
let labels;
class FakeAudio {
  constructor() {
    audio = this;
    this.pause = vi.fn();
  }
  play() {
    const label = labels.get(this.src);
    if (!label) return Promise.resolve();
    if (blocked) return Promise.reject(new DOMException("Not allowed", "NotAllowedError"));
    heard.push(label);
    return Promise.resolve();
  }
}
const clip = async body => Object.assign(new Blob(["sound"]), { label: body.phrase ?? body.text });
const endClip = () => act(async () => audio.onended?.());

class Recognition {
  static last;
  constructor() { Recognition.last = this; }
  start() {}
  stop() { this.onend(); }
  abort() {}
  say(words) { act(() => this.onresult({ results: [Object.assign([{ transcript: words }], { isFinal: true })] })); }
}

beforeEach(() => {
  heard = [];
  labels = new Map();
  blocked = false;
  let urls = 0;
  URL.createObjectURL = blob => {
    const url = "blob:" + ++urls;
    labels.set(url, blob.label);
    return url;
  };
  URL.revokeObjectURL = () => {};
  window.Audio = FakeAudio;
  window.SpeechRecognition = Recognition;
  const voices = [{ localService: true, lang: "en-US", name: "Device" }];
  window.speechSynthesis = {
    getVoices: () => voices, cancel: vi.fn(),
    speak: utterance => { if (utterance.text) heard.push("browser: " + utterance.text); },
  };
  window.SpeechSynthesisUtterance = function Utterance(text) { this.text = text; };
  window.localStorage.clear();
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
  getAllUserNotes.mockResolvedValue({ userNotes: notes });
  getMarginSettings.mockResolvedValue(settings);
  getMarginVoice.mockResolvedValue(voiceSettings(true));
  speakMargin.mockImplementation(clip);
  askMargin.mockResolvedValue(answered);
});
afterEach(() => {
  delete window.Audio;
  delete window.SpeechRecognition;
  delete window.speechSynthesis;
  vi.resetAllMocks();
});

const click = name => fireEvent.click(screen.getByRole("button", { name }));
const nav = () => within(screen.getByRole("navigation", { name: "Workspace" }));
async function openAsk() {
  const view = render(<App />);
  await screen.findByRole("searchbox", { name: "Search notes" });
  fireEvent.click(await nav().findByRole("button", { name: "Ask" }));
  await act(async () => {});
  return view;
}
async function typeQuestion() {
  const box = screen.getByRole("textbox", { name: "Ask Margin about your notes" });
  fireEvent.change(box, { target: { value: "How long is the lock-in?" } });
  await act(async () => fireEvent.submit(box.closest("form")));
}
async function askAloud() {
  click("Speak your question");
  await act(async () => {});
  Recognition.last.say("how long is the lock-in");
  await act(async () => click("Done"));
}
const listen = () => act(async () => click("Listen"));

test("out loud, it speaks while looking, then the answer, one clip at a time", async () => {
  let reply;
  askMargin.mockReturnValue(new Promise(resolve => { reply = resolve; }));
  await openAsk();
  await askAloud();
  expect(heard).toEqual([expect.stringMatching(/^searching-/)]);
  await act(async () => reply(answered));
  // The answer waits for the first line to finish.
  expect(heard).toHaveLength(1);
  for (let i = 0; i < 3; i++) await endClip();
  expect(heard.slice(1)).toEqual(["lead-1", fact, closing]);
  expect(speakMargin).toHaveBeenCalledWith({ text: fact, ticket: "ticket-fact" }, expect.any(AbortSignal));
  expect(screen.getByRole("button", { name: "Stop voice" })).toBeVisible();
  await endClip();
  expect(screen.queryByRole("button", { name: "Stop voice" })).toBeNull();
});

test("hearing an answer again fetches nothing new", async () => {
  await openAsk();
  await typeQuestion();
  await listen();
  for (let i = 0; i < 3; i++) await endClip();
  const fetched = speakMargin.mock.calls.length;
  await listen();
  for (let i = 0; i < 3; i++) await endClip();
  expect(speakMargin).toHaveBeenCalledTimes(fetched);
  expect(heard).toHaveLength(6);
});

test("when a clip fails, the browser's voice says the rest with the same words", async () => {
  speakMargin.mockImplementation(body => body.text === fact ? Promise.reject(new Error("offline")) : clip(body));
  await openAsk();
  await typeQuestion();
  await listen();
  await endClip();
  expect(heard).toEqual(["lead-1", "browser: " + fact, "browser: " + closing]);
});

test("once the allowance is used up, the next reply goes straight to the browser", async () => {
  const data = new Blob(["{}"]);
  data.text = async () => JSON.stringify({ status: "used-up", resetsAt: new Date(Date.now() + 60000).toISOString() });
  speakMargin.mockRejectedValue({ response: { status: 429, data } });
  await openAsk();
  await typeQuestion();
  await listen();
  click("Stop voice");
  const fetched = speakMargin.mock.calls.length;
  heard.length = 0;
  await listen();
  expect(speakMargin).toHaveBeenCalledTimes(fetched);
  expect(heard).toEqual(["browser: Okay, so... right, here it is.", "browser: " + fact, "browser: " + closing]);
});

test("if the phone refuses to play, the browser's voice takes over", async () => {
  blocked = true;
  await openAsk();
  await typeQuestion();
  await listen();
  expect(heard).toEqual(["browser: Okay, so... right, here it is.", "browser: " + fact, "browser: " + closing]);
});

test.each([
  ["Stop", () => click("Stop voice")],
  ["a new question", () => typeQuestion()],
  ["leaving the screen", () => fireEvent.click(nav().getByRole("button", { name: "All notes" }))],
  ["logging out", view => {
    useAuth.mockReturnValue({ status: "anonymous", isLoggedIn: false, username: "" });
    view.rerender(<App />);
  }],
])("%s silences the voice and cancels what is still on its way", async (_name, end) => {
  const signals = [];
  speakMargin.mockImplementation((body, signal) => {
    signals.push(signal);
    return body.phrase ? clip(body) : new Promise(() => {});
  });
  const view = await openAsk();
  await typeQuestion();
  await listen();
  audio.pause.mockClear();
  await act(async () => end(view));
  expect(signals.length).toBeGreaterThan(1);
  expect(signals.every(signal => signal.aborted)).toBe(true);
  expect(audio.pause).toHaveBeenCalled();
  expect(heard).toEqual(["lead-1"]);
});

test("the voice is off until turned on, offered once, and never names who provides it", async () => {
  getMarginVoice.mockResolvedValue(voiceSettings(false));
  setMarginVoice.mockImplementation(async on => voiceSettings(on));
  const first = await openAsk();
  await typeQuestion();
  await listen();
  expect(speakMargin).not.toHaveBeenCalled();
  const offer = screen.getByRole("region", { name: "Margin’s voice" });
  expect(offer).toHaveTextContent("outside voice service");
  expect(document.body).not.toHaveTextContent(/deepgram|flux|colin/i);
  await act(async () => click("Use Margin’s voice"));
  expect(setMarginVoice).toHaveBeenCalledWith(true, 1);
  expect(screen.queryByRole("region", { name: "Margin’s voice" })).toBeNull();
  first.unmount();
  setMarginVoice.mockClear();
  await openAsk();
  await typeQuestion();
  expect(screen.queryByRole("region", { name: "Margin’s voice" })).toBeNull();
});

test("the settings switch turns it on and off, and Turn everything off includes it", async () => {
  getMarginVoice.mockResolvedValue(voiceSettings(false));
  setMarginVoice.mockImplementation(async on => voiceSettings(on));
  setMarginFeature.mockResolvedValue(settings);
  await openAsk();
  fireEvent.click(screen.getByText("Margin and privacy", { selector: "button" }));
  const toggle = screen.getByRole("switch", { name: "Margin’s voice" });
  expect(toggle).not.toBeChecked();
  await act(async () => fireEvent.click(toggle));
  expect(toggle).toBeChecked();
  await act(async () => click("Turn everything off"));
  expect(setMarginVoice).toHaveBeenLastCalledWith(false, 1);
});

test("a server without the hosted voice leaves everything as it was", async () => {
  getMarginVoice.mockRejectedValue({ response: { status: 404 } });
  await openAsk();
  await typeQuestion();
  await listen();
  expect(speakMargin).not.toHaveBeenCalled();
  expect(heard[0]).toBe("browser: Okay, so... right, here it is.");
  expect(screen.queryByRole("region", { name: "Margin’s voice" })).toBeNull();
  fireEvent.click(screen.getByText("Margin and privacy", { selector: "button" }));
  expect(screen.queryByRole("switch", { name: "Margin’s voice" })).toBeNull();
});
