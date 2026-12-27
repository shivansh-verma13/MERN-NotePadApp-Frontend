import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import { useAuth } from "../context/AuthContext";
import {
  askMargin, createNote, getAllUserNotes, getMarginSettings, readNotePhoto, setMarginFeature, tidyWords,
} from "../helpers/api-communicators";
import { shrinkPhoto } from "../helpers/photo";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../helpers/api-communicators", () => ({
  getAllUserNotes: vi.fn(), getResearchCapability: vi.fn(), createNote: vi.fn(), deleteUserNote: vi.fn(), updateUserNote: vi.fn(),
  getMarginSettings: vi.fn(), setMarginFeature: vi.fn(), askMargin: vi.fn(), tidyWords: vi.fn(), readNotePhoto: vi.fn(),
}));
vi.mock("../helpers/photo", () => ({ shrinkPhoto: vi.fn() }));
const { route } = vi.hoisted(() => ({ route: { search: "" } }));
vi.mock("react-router-dom", () => ({
  useNavigate: () => () => {}, useLocation: () => route, useBlocker: () => ({ state: "unblocked" }),
}));

const notes = [
  { _id: "flat", title: "Flat visit", content: "Rent is due on the 5th.\nLock-in is 11 months.", revision: 2 },
  { _id: "shop", title: "Groceries", content: "Buy dal" },
];
const quote = "Lock-in is 11 months.";
const source = { noteId: "flat", title: "Flat visit", revision: 2, start: notes[0].content.indexOf(quote), end: notes[0].content.length, quote };
const answered = { status: "answered", sentences: [{ text: "The lock-in is 11 months.", sources: [0] }], sources: [source], used: 4, limit: 20 };

function settings({ ask = true, tidy = true, photo = true, used = 3, available = true } = {}) {
  const feature = (on, count, limit) => ({ on, version: 1, used: count, limit });
  return { available, features: { ask: feature(ask, used, 20), tidy: feature(tidy, 0, 10), photo: feature(photo, 0, 5) }, resetsAt: "2026-12-24T00:00:00.000Z" };
}

let recognitions;
class Recognition {
  constructor() { recognitions.push(this); }
  start() {}
  stop() { this.onend(); }
  abort() {}
  say(...words) { act(() => this.onresult({ results: words.map(transcript => Object.assign([{ transcript }], { isFinal: true })) })); }
}

let spoken;
let voices;
beforeEach(() => {
  recognitions = [];
  spoken = [];
  voices = [{ localService: false, lang: "en-US", name: "Online" }, { localService: true, lang: "en-US", name: "Device" }];
  window.SpeechRecognition = Recognition;
  window.speechSynthesis = { getVoices: () => voices, speak: utterance => { if (utterance.text) spoken.push(utterance); }, cancel: vi.fn() };
  window.SpeechSynthesisUtterance = function Utterance(text) { this.text = text; };
  window.localStorage.clear();
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  window.scrollBy = () => {};
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
  getAllUserNotes.mockResolvedValue({ userNotes: notes });
  getMarginSettings.mockResolvedValue(settings());
});
afterEach(() => {
  vi.useRealTimers();
  delete window.SpeechRecognition;
  delete window.speechSynthesis;
  vi.resetAllMocks();
});

const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const nav = () => within(screen.getByRole("navigation", { name: "Workspace" }));
async function open() {
  const view = render(<App />);
  await screen.findByRole("searchbox", { name: "Search notes" });
  return view;
}
async function openAsk() {
  const view = await open();
  fireEvent.click(await nav().findByRole("button", { name: "Ask" }));
  return view;
}
function ask(question = "How long is the lock-in?") {
  fireEvent.change(screen.getByRole("textbox", { name: "Ask Margin about your notes" }), { target: { value: question } });
  fireEvent.submit(screen.getByRole("textbox", { name: "Ask Margin about your notes" }).closest("form"));
}

test.each([
  ["not found", () => getMarginSettings.mockRejectedValue({ response: { status: 404 } })],
  ["not available", () => getMarginSettings.mockResolvedValue(settings({ available: false }))],
])("Margin is hidden when the server says %s", async (_name, arrange) => {
  arrange();
  await open();
  await waitFor(() => expect(getMarginSettings).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Ask" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Speak" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Photo" })).toBeNull();
  expect(screen.queryByText("Margin and privacy")).toBeNull();
});

test("Ask needs consent first, then answers with the quoted line and opens the note there", async () => {
  getMarginSettings.mockResolvedValue(settings({ ask: false }));
  setMarginFeature.mockResolvedValue(settings());
  askMargin.mockResolvedValue(answered);
  await openAsk();
  expect(screen.queryByRole("textbox", { name: "Ask Margin about your notes" })).toBeNull();
  click("Turn on Margin");
  await screen.findByRole("textbox", { name: "Ask Margin about your notes" });
  expect(setMarginFeature).toHaveBeenCalledWith("ask", true, 1);
  ask();
  const log = screen.getByRole("log", { name: "Conversation" });
  expect(await within(log).findByText(quote)).toBeVisible();
  expect(log).toHaveTextContent("The lock-in is 11 months.1");
  expect(screen.getByText(/16 questions left today/)).toBeVisible();
  ask("And the rent?");
  await waitFor(() => expect(askMargin).toHaveBeenLastCalledWith({ question: "And the rent?", previousQuestion: "How long is the lock-in?" }, expect.any(AbortSignal)));
  click("Open note 1: Flat visit");
  await waitFor(() => expect(document.getSelection().toString()).toBe(quote));
  expect(screen.getByRole("textbox", { name: "Content" })).toHaveFocus();
  // The chat is still there when coming back.
  fireEvent.click(nav().getByRole("button", { name: "Ask" }));
  expect(screen.getAllByText("How long is the lock-in?").length).toBeGreaterThan(0);
  expect(document.body).not.toHaveTextContent(/cloudflare|\bAI\b/i);
});

test("a second press is ignored and a slow reply says what is happening as time passes", async () => {
  askMargin.mockReturnValue(new Promise(() => {}));
  await openAsk();
  vi.useFakeTimers();
  ask();
  ask("Again?");
  expect(askMargin).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Sure, give me a second to go through your notes…")).toBeVisible();
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByText("Reading the lines that match best…")).toBeVisible();
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.getByText(/taking longer than usual/)).toBeVisible();
});

test("not found offers nearby notes, and running out offers search instead", async () => {
  askMargin.mockResolvedValueOnce({ status: "not-found", nearby: [source], used: 4, limit: 20 })
    .mockRejectedValueOnce({ response: { status: 429, data: { status: "used-up", resetsAt: "2026-12-24T00:00:00.000Z" } } });
  await openAsk();
  ask("Who has the key?");
  expect(await screen.findByText(/couldn’t find that in your notes. These might help/)).toBeVisible();
  expect(within(screen.getByRole("log")).getByRole("button", { name: "Flat visit" })).toBeVisible();
  ask("Anything else?");
  expect(await screen.findByRole("heading", { name: "That’s all for today" })).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "Ask Margin about your notes" })).toBeNull();
  click("Search instead");
  expect(screen.getByRole("searchbox", { name: "Search notes" })).toHaveFocus();
});

test("a limit says whose it was", async () => {
  askMargin.mockRejectedValueOnce({ response: { status: 429, data: { status: "used-up", scope: "new-accounts", resetsAt: "2026-12-24T00:00:00.000Z" } } });
  await openAsk();
  ask("Who has the key?");
  expect(await screen.findByText(/Newer accounts have used up what they share today\. Questions come back at/)).toBeVisible();
});

test("Listen uses only a voice built into the device and stops on leaving", async () => {
  askMargin.mockResolvedValue(answered);
  await openAsk();
  ask();
  fireEvent.click(await screen.findByRole("button", { name: "Listen" }));
  expect(spoken.map(item => [item.text, item.voice.name])).toEqual([["Okay, so... right, here it is.", "Device"], ["The lock-in is 11 months.", "Device"]]);
  window.speechSynthesis.cancel.mockClear();
  fireEvent.click(nav().getByRole("button", { name: "All notes" }));
  expect(window.speechSynthesis.cancel).toHaveBeenCalled();
});

test("a natural online voice is used only after it is turned on", async () => {
  voices = [...voices, { localService: false, lang: "en-US", name: "Aria Online (Natural)" }];
  askMargin.mockResolvedValue(answered);
  await openAsk();
  ask();
  fireEvent.click(await screen.findByRole("button", { name: "Listen" }));
  expect(new Set(spoken.map(item => item.voice.name))).toEqual(new Set(["Device"]));
  fireEvent.click(screen.getByText("Margin and privacy", { selector: "button" }));
  fireEvent.click(screen.getByRole("switch", { name: "Natural voice" }));
  spoken.length = 0;
  fireEvent.click(nav().getByRole("button", { name: "Ask" }));
  fireEvent.click(screen.getByRole("button", { name: "Listen" }));
  expect(new Set(spoken.map(item => item.voice.name))).toEqual(new Set(["Aria Online (Natural)"]));
  window.localStorage.removeItem("notes-natural-voice");
});

test("an allowed online voice prefers the British male one", async () => {
  voices = [...voices, { localService: false, lang: "en-US", name: "Aria Online (Natural)" }, { localService: false, lang: "en-GB", name: "Google UK English Male" }];
  window.localStorage.setItem("notes-natural-voice", "on");
  askMargin.mockResolvedValue(answered);
  await openAsk();
  ask();
  fireEvent.click(await screen.findByRole("button", { name: "Listen" }));
  expect(new Set(spoken.map(item => item.voice.name))).toEqual(new Set(["Google UK English Male"]));
});

test("without a device voice or speech recognition, Listen and Speak are not offered", async () => {
  voices = [{ localService: false, lang: "en-US" }];
  delete window.SpeechRecognition;
  askMargin.mockResolvedValue(answered);
  await openAsk();
  ask();
  await screen.findByText(quote);
  expect(screen.queryByRole("button", { name: "Listen" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Speak" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Speak your question" })).toBeNull();
});

test("asking out loud listens, looks, then answers aloud without saying where it came from", async () => {
  askMargin.mockResolvedValue(answered);
  await openAsk();
  click("Speak your question");
  expect(screen.getByRole("heading", { name: "Ask out loud" })).toHaveFocus();
  recognitions[0].say("how long is the lock-in");
  await act(async () => click("Done"));
  expect(await screen.findByText("Margin is answering")).toBeVisible();
  expect(askMargin).toHaveBeenCalledWith({ question: "how long is the lock-in" }, expect.any(AbortSignal));
  expect(spoken.map(item => item.text)).toEqual([expect.stringMatching(/^(Sure|Okay)/), "The lock-in is 11 months."]);
  expect(screen.queryByText(/from your note|From “/i)).toBeNull();
  expect(button("Open note")).toBeVisible();
  click("Stop voice");
  expect(screen.queryByRole("button", { name: "Stop voice" })).toBeNull();
  click("Back to chat");
  expect(button("Speak your question")).toHaveFocus();
});

test("settings turn features and reading aloud off", async () => {
  askMargin.mockResolvedValue(answered);
  setMarginFeature.mockImplementation(async (feature) => settings({ [feature]: false }));
  await open();
  await screen.findByRole("button", { name: "Speak" });
  fireEvent.click(screen.getByText("Margin and privacy", { selector: "button" }));
  expect(screen.getByText("Today: 3 of 20 questions used.")).toBeVisible();
  fireEvent.click(screen.getByRole("switch", { name: "Read answers aloud" }));
  expect(screen.getByRole("switch", { name: "Read answers aloud" })).not.toBeChecked();
  expect(window.localStorage.getItem("notes.read-aloud")).toBe("off");
  await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Ask my notebook" })));
  expect(setMarginFeature).toHaveBeenCalledWith("ask", false, 1);
  expect(screen.getByRole("switch", { name: "Ask my notebook" })).not.toBeChecked();
});

test("a spoken note keeps the exact words without consent and saves only on Save", async () => {
  getMarginSettings.mockResolvedValue(settings({ tidy: false }));
  createNote.mockResolvedValue({ note: { _id: "new", title: "call the movers", content: "call the movers" } });
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Speak" }));
  click("Start speaking");
  recognitions[0].say("call the movers");
  await act(async () => click("Stop and tidy"));
  await act(async () => click("Keep my exact words"));
  expect(screen.getByRole("textbox", { name: "Content" }, {})).toBeDefined();
  expect(tidyWords).not.toHaveBeenCalled();
  expect(setMarginFeature).not.toHaveBeenCalled();
  expect(createNote).not.toHaveBeenCalled();
  await act(async () => click("Save note"));
  expect(createNote).toHaveBeenCalledWith("call the movers", "call the movers", expect.stringMatching(/^\d+\./));
  expect(screen.queryByRole("heading", { name: "Speak a note" })).toBeNull();
});

test("tidied words can be swapped back, and a failed save retries with the same key", async () => {
  tidyWords.mockResolvedValue({ status: "tidied", title: "Saturday", body: "Call the movers." });
  createNote.mockRejectedValue({});
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Speak" }));
  click("Start speaking");
  recognitions[0].say("um call the movers");
  await act(async () => click("Stop and tidy"));
  const form = screen.getByRole("form", { name: "Check and save" });
  expect(within(form).getByRole("textbox", { name: "Content" })).toHaveValue("Call the movers.");
  click("Keep my exact words");
  expect(within(form).getByRole("textbox", { name: "Content" })).toHaveValue("um call the movers");
  await act(async () => click("Save note"));
  expect(within(form).getByRole("alert")).toHaveTextContent("Your words are still here");
  await act(async () => click("Save note"));
  expect(createNote.mock.calls[0][2]).toBe(createNote.mock.calls[1][2]);
  // Moving away keeps the unsaved words.
  fireEvent.click(nav().getByRole("button", { name: "All notes" }));
  fireEvent.click(button("Speak"));
  expect(within(screen.getByRole("form", { name: "Check and save" })).getByRole("textbox", { name: "Content" })).toHaveValue("um call the movers");
});

test("a blocked microphone is explained", async () => {
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Speak" }));
  click("Start speaking");
  act(() => recognitions[0].onerror({ error: "not-allowed" }));
  expect(screen.getByRole("alert")).toHaveTextContent("The microphone is blocked");
});

test("a photo is read, doubtful words are marked, and nothing saves until Save", async () => {
  const small = new Blob(["jpeg"], { type: "image/jpeg" });
  shrinkPhoto.mockResolvedValue(small);
  readNotePhoto.mockResolvedValue({ status: "read", title: "Dal", text: "4 whistles", unsure: [{ start: 2, end: 10 }] });
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Photo" }));
  await act(async () => fireEvent.change(screen.getByLabelText("Choose a photo"), { target: { files: [new File(["x"], "page.png")] } }));
  expect(readNotePhoto).toHaveBeenCalledWith(small, expect.any(AbortSignal));
  expect(screen.getByText(/Check every word against your photo/)).toBeVisible();
  click("Check the word whistles");
  const content = screen.getByRole("textbox", { name: "Content" });
  expect(content).toHaveFocus();
  expect([content.selectionStart, content.selectionEnd]).toEqual([2, 10]);
  expect(createNote).not.toHaveBeenCalled();
  click("Discard");
  expect(screen.queryByRole("heading", { name: "Add from a photo" })).toBeNull();
});

test("logging out clears the chat", async () => {
  askMargin.mockResolvedValue(answered);
  const { rerender } = await openAsk();
  ask();
  await screen.findByText(quote);
  useAuth.mockReturnValue({ status: "anonymous", isLoggedIn: false, username: "" });
  rerender(<App />);
  expect(screen.queryByText("How long is the lock-in?")).toBeNull();
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
  rerender(<App />);
  fireEvent.click(await within(await screen.findByRole("navigation", { name: "Workspace" })).findByRole("button", { name: "Ask" }));
  expect(screen.queryByText("How long is the lock-in?")).toBeNull();
});

test("when the answer is the note's own line, the voice says it without saying it was written", async () => {
  askMargin.mockResolvedValue({ ...answered, sentences: [{ text: "- You wrote: lock-in is 11 months", sources: [0] }] });
  await openAsk();
  click("Speak your question");
  recognitions[0].say("how long is the lock-in");
  await act(async () => click("Done"));
  expect(await screen.findByText("Lock-in is 11 months")).toBeVisible();
  expect(spoken.at(-1).text).toBe("Lock-in is 11 months.");
});
