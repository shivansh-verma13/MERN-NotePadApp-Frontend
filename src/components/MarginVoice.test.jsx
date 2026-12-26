import { vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import { useAuth } from "../context/AuthContext";
import {
  askMargin, getAllUserNotes, getMarginSettings, getMarginVoice, setMarginFeature, setMarginVoice, speakMargin,
} from "../helpers/api-communicators";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
// The on-device judge of whether a question is finished; silent unless a test speaks for it.
const turn = vi.hoisted(() => ({ release: null, close: null, heard: null }));
vi.mock("../helpers/turn-listener", () => ({
  createTurnListener: () => ({ listen: heard => { turn.heard = heard; return turn.release; }, close: turn.close }),
}));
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
// A reply without a stream, as in a browser that cannot read one.
const clip = async body => ({ blob: async () => Object.assign(new Blob(["sound"]), { label: body.phrase ?? body.text }) });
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
  turn.release = vi.fn();
  turn.close = vi.fn();
  turn.heard = null;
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
  for (let i = 0; i < 2; i++) await endClip();
  // One line while looking is enough: next come the facts.
  expect(heard.slice(1)).toEqual([fact, closing]);
  expect(speakMargin).toHaveBeenCalledWith({ text: fact, ticket: "ticket-fact" }, expect.any(AbortSignal));
  expect(screen.getByRole("button", { name: "Stop voice" })).toBeVisible();
  await endClip();
  expect(screen.queryByRole("button", { name: "Stop voice" })).toBeNull();
});

test("the question does not wait for the line said while looking, and an answer that comes first drops it", async () => {
  speakMargin.mockImplementation(body => body.phrase ? new Promise(() => {}) : clip(body));
  await openAsk();
  await askAloud();
  expect(askMargin).toHaveBeenCalledTimes(1);
  expect(heard).toEqual([fact]);
  await endClip();
  expect(heard).toEqual([fact, closing]);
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
  const data = { status: "used-up", resetsAt: new Date(Date.now() + 60000).toISOString() };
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
  // The first line had already arrived.
  expect(signals.at(-1).aborted).toBe(true);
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

test("going quiet sends the question without pressing anything, once", async () => {
  await openAsk();
  click("Speak your question");
  await act(async () => {});
  vi.useFakeTimers();
  try {
    Recognition.last.say("how long is");
    await act(async () => vi.advanceTimersByTime(1000));
    Recognition.last.say("how long is the lock-in");
    await act(async () => vi.advanceTimersByTime(1000));
    // Still talking a moment ago, so nothing is sent yet.
    expect(askMargin).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(5000));
  } finally { vi.useRealTimers(); }
  expect(askMargin).toHaveBeenCalledTimes(1);
  expect(askMargin.mock.calls[0][0].question).toBe("how long is the lock-in");
});

test("after No thanks, Margin's voice can still be turned on from the screen", async () => {
  getMarginVoice.mockResolvedValue(voiceSettings(false));
  setMarginVoice.mockImplementation(async on => voiceSettings(on));
  await openAsk();
  await typeQuestion();
  click("No thanks");
  expect(screen.queryByRole("region", { name: "Margin’s voice" })).toBeNull();
  click("Use Margin’s voice");
  await act(async () => within(screen.getByRole("region", { name: "Margin’s voice" }))
    .getByRole("button", { name: "Use Margin’s voice" }).click());
  expect(setMarginVoice).toHaveBeenCalledWith(true, 1);
  expect(screen.queryByRole("button", { name: "Use Margin’s voice" })).toBeNull();
});

async function listening(run) {
  await openAsk();
  click("Speak your question");
  await act(async () => {});
  vi.useFakeTimers();
  try {
    await run(ms => act(async () => vi.advanceTimersByTime(ms)));
  } finally { vi.useRealTimers(); }
}
const verdict = finished => act(async () => turn.heard.onVerdict(finished));

test("a finished question is answered without waiting for the timer, and the microphone is released", async () => {
  await listening(async wait => {
    Recognition.last.say("how long is the lock-in");
    await verdict(true);
    await wait(200);
  });
  expect(askMargin).toHaveBeenCalledTimes(1);
  expect(turn.release).toHaveBeenCalled();
});

test("a question judged unfinished is waited for, and the next pause is judged again", async () => {
  await listening(async wait => {
    Recognition.last.say("what time is my train to");
    await verdict(false);
    // Words that arrive late do not shorten the wait.
    Recognition.last.say("what time is my train to");
    await wait(2500);
    expect(askMargin).not.toHaveBeenCalled();
    await act(async () => turn.heard.onSpeech());
    Recognition.last.say("what time is my train to Delhi");
    await verdict(true);
    await wait(200);
  });
  expect(askMargin.mock.calls.map(call => call[0].question)).toEqual(["what time is my train to Delhi"]);
});

test("a pause judged unfinished does not keep listening for ever", async () => {
  await listening(async wait => {
    Recognition.last.say("remind me about");
    await verdict(false);
    await wait(3100);
  });
  expect(askMargin).toHaveBeenCalledTimes(1);
});

test("a finished verdict waits for the words to arrive", async () => {
  await listening(async wait => {
    await verdict(true);
    await wait(10000);
    expect(askMargin).not.toHaveBeenCalled();
    Recognition.last.say("where did I park");
    await wait(200);
  });
  expect(askMargin).toHaveBeenCalledTimes(1);
});

test("leaving voice Ask ends the model's worker", async () => {
  await openAsk();
  click("Speak your question");
  await act(async () => {});
  await act(async () => click("Cancel"));
  expect(turn.release).toHaveBeenCalled();
  expect(turn.close).toHaveBeenCalled();
});

test("words that keep coming after a finished verdict are waited for", async () => {
  await listening(async wait => {
    Recognition.last.say("where did I");
    await verdict(true);
    await wait(50);
    Recognition.last.say("where did I park");
    await wait(500);
    expect(askMargin).not.toHaveBeenCalled();
    await wait(500);
  });
  expect(askMargin).toHaveBeenCalledTimes(1);
  expect(askMargin.mock.calls[0][0].question).toBe("where did I park");
});

test("the same words sent again with a full stop do not start the wait over", async () => {
  await listening(async wait => {
    Recognition.last.say("where did I park");
    await wait(1500);
    Recognition.last.say("Where did I park?");
    await wait(400);
  });
  expect(askMargin.mock.calls.map(call => call[0].question)).toEqual(["Where did I park?"]);
});

const many = ["One part.", "Two part.", "Three part.", "Four part."];
const longAnswer = { ...answered, speech: many.map((text, index) => ({ text, ticket: "ticket-" + index })) };
const asked = () => speakMargin.mock.calls.map(([body]) => body.phrase ?? body.text);

test("the parts of a reply are asked for early, one after another, and played in order", async () => {
  askMargin.mockResolvedValue(longAnswer);
  const waiting = new Map();
  speakMargin.mockImplementation(body => new Promise(resolve => waiting.set(body.phrase ?? body.text, () => resolve(clip(body)))));
  await openAsk();
  await typeQuestion();
  await listen();
  // The first one has the voice to itself, so it starts as soon as it can.
  expect(asked()).toEqual(["lead-1"]);
  await act(async () => waiting.get("lead-1")());
  expect(heard).toEqual(["lead-1"]);
  // Everything else is fetched before the first clip has finished.
  for (const text of many) {
    expect(asked().at(-1)).toBe(text);
    await act(async () => waiting.get(text)());
  }
  expect(heard).toEqual(["lead-1"]);
  for (let i = 0; i < 5; i++) await endClip();
  expect(heard).toEqual(["lead-1", ...many]);
  expect(speakMargin).toHaveBeenCalledTimes(5);
});

const busy = () => Promise.reject({ response: { status: 429, data: { status: "busy" } } });

test.each([
  ["once is waited out", 1, ["lead-1", fact]],
  ["twice leaves it to the browser", 2, ["lead-1", "browser: " + fact, "browser: " + closing]],
])("a busy refusal %s", async (_name, refusals, expected) => {
  let left = refusals;
  speakMargin.mockImplementation(body => body.text === fact && left-- > 0 ? busy() : clip(body));
  await openAsk();
  await typeQuestion();
  vi.useFakeTimers();
  try {
    await listen();
    await endClip();
    await act(async () => vi.advanceTimersByTimeAsync(2500));
  } finally { vi.useRealTimers(); }
  expect(heard).toEqual(expected);
});
