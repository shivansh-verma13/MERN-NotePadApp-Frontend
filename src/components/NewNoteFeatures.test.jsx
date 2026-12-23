import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import LooseEnds from "./LooseEnds";
import RemindsMe from "./RemindsMe";
import { useAuth } from "../context/AuthContext";
import { createNote, deleteUserNote, getAllUserNotes, getLooseEndsDone, setLooseEndDone, updateUserNote } from "../helpers/api-communicators";
import { findLooseEnds } from "../helpers/loose-ends";
import { editedParagraph, relatedNote } from "../helpers/related-notes";
import { noteDocument } from "../helpers/note-formatting";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../helpers/api-communicators", () => ({
  getAllUserNotes: vi.fn(), getResearchCapability: vi.fn(), createNote: vi.fn(), deleteUserNote: vi.fn(),
  updateUserNote: vi.fn(), getLooseEndsDone: vi.fn(), setLooseEndDone: vi.fn(),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ search: "" }),
  useBlocker: () => ({ state: "unblocked" }),
}));

beforeAll(() => {
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

const click = name => fireEvent.click(screen.getByRole("button", { name }));
const type = value => act(() => { screen.getByLabelText("Content", { exact: true }).editor.commands.setContent(noteDocument(value)); });
const rows = () => within(screen.getByRole("list", { name: "Your notes" })).getAllByRole("listitem");
const limited = seconds => ({ response: { status: 429, headers: { "retry-after": String(seconds) } } });
const notes = [
  { _id: "a1", title: "Travel plans", content: "Book the train" },
  { _id: "a2", title: "Groceries", content: "Buy mix" },
];

async function showApp() {
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
  getAllUserNotes.mockResolvedValueOnce({ userNotes: notes });
  render(<App />);
  await screen.findByRole("searchbox");
}

test("one-note replies add, replace and remove single notes", async () => {
  await showApp();
  createNote.mockResolvedValueOnce({ note: { _id: "a3", title: "Budget", content: "Expenses" } });
  click("New note");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Budget" } });
  type("Expenses");
  click("Save note");
  expect(await screen.findByRole("heading", { name: "Budget" })).toBeVisible();
  expect(rows()).toHaveLength(3);
  updateUserNote.mockResolvedValueOnce({ note: { _id: "a3", title: "Budget", content: "More expenses", revision: 1 } });
  type("More expenses");
  click("Save note");
  await waitFor(() => expect(screen.getByRole("status", { name: "Save status" })).toHaveTextContent("Saved"));
  expect(rows()).toHaveLength(3);
  expect(rows()[2]).toHaveTextContent("More expenses");
  deleteUserNote.mockResolvedValueOnce({ deleted: "a3" });
  click("Delete note");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete note" }));
  await waitFor(() => expect(rows()).toHaveLength(2));
});

test("a replayed one-note create opens the original note", async () => {
  await showApp();
  createNote.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({ note: { _id: "a3", title: "Budget", content: "Expenses" } });
  click("New note");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Budget" } });
  type("Expenses");
  click("Save note");
  await screen.findByRole("alert");
  click("Save note");
  expect(await screen.findByRole("heading", { name: "Budget" })).toBeVisible();
});

test("rate limits on loading and deleting are explained", async () => {
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
  getAllUserNotes.mockRejectedValueOnce(limited(240)).mockResolvedValueOnce({ userNotes: notes });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Wait about 4 minutes");
  click("Retry loading notes");
  await screen.findByRole("searchbox");
  deleteUserNote.mockRejectedValueOnce(limited(30));
  click("Delete note");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete note" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests. Wait a minute");
});

test("the workspace opens Loose ends", async () => {
  await showApp();
  getLooseEndsDone.mockResolvedValueOnce({ done: [] });
  click("Loose ends");
  expect(await screen.findByText("Nothing open right now.")).toBeVisible();
});

test("loose ends come from boxes, todo lines and questions, with repeats keyed apart", async () => {
  const items = await findLooseEnds([{ _id: "n", title: "T", content:
    "- [ ] Call movers\n☐ Buy boxes\ntodo: pack\nTo do paint\nIs water included?\nIs water included?\n- [x] Done?\ntodos are fine\nplain line" }]);
  expect(items.map(item => item.text)).toEqual(["Call movers", "Buy boxes", "pack", "paint", "Is water included?", "Is water included?"]);
  expect(items.every(item => /^[a-f0-9]{64}$/.test(item.key))).toBe(true);
  expect(new Set(items.map(item => item.key)).size).toBe(6);
  const [edited] = await findLooseEnds([{ _id: "n", title: "T", content: "- [ ] Call the movers" }]);
  expect(edited.key).not.toBe(items[0].key);
});

test("ticking hides a loose end, a failed tick brings it back, and saved ticks stay hidden", async () => {
  const note = { _id: "n", title: "Move", content: "todo first\ntodo second" };
  const [first] = await findLooseEnds([note]);
  getLooseEndsDone.mockResolvedValueOnce({ done: [{ noteId: "n", key: first.key }] });
  setLooseEndDone.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({});
  render(<LooseEnds notes={[note]} />);
  const box = await screen.findByRole("checkbox", { name: /second/ });
  expect(screen.queryByRole("checkbox", { name: /first/ })).not.toBeInTheDocument();
  fireEvent.click(box);
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t save that tick");
  fireEvent.click(screen.getByRole("checkbox", { name: /second/ }));
  await waitFor(() => expect(screen.getByText("Nothing open right now.")).toBeVisible());
  expect(setLooseEndDone).toHaveBeenLastCalledWith("n", expect.stringMatching(/^[a-f0-9]{64}$/), true);
});

test("loose ends still list, and can retry, when saved ticks cannot be read", async () => {
  getLooseEndsDone.mockRejectedValueOnce(limited(60)).mockResolvedValueOnce({ done: [] });
  render(<LooseEnds notes={[{ _id: "n", title: "Move", content: "todo first" }]} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");
  expect(await screen.findByRole("checkbox", { name: /first/ })).toBeVisible();
  click("Try again");
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

const older = { _id: "b1", title: "Call with the owner", content: "Owner will repair the geyser before we move in." };
const other = { _id: "b0", title: "Recipes", content: "Dal and rice" };
const paragraph = "Need to check the geyser repair before we shift.";

test("related notes need two uncommon words and are never the open or a newer note", () => {
  expect(relatedNote(paragraph, [other, older]).id).toBe("b1");
  expect(relatedNote(paragraph, [other, older], "b2").id).toBe("b1");
  expect(relatedNote(paragraph, [other, older], "b1")).toBeNull();
  expect(relatedNote(paragraph, [other, older], "a9")).toBeNull();
  expect(relatedNote("The geyser is something we should think about soon", [other, older])).toBeNull();
  expect(editedParagraph("one\ntwo\nthree", "one\ntwo more\nthree")).toBe("two more");
  expect(editedParagraph("one", "one\n")).toBe("one");
});

test("200 long notes are searched quickly", () => {
  const many = Array.from({ length: 200 }, (_, index) => ({ _id: "c" + String(index).padStart(3, "0"), title: "Note " + index,
    content: ("filler words about topic" + index + " and more\n").repeat(400) }));
  const started = performance.now();
  relatedNote(paragraph, [...many, older]);
  relatedNote(paragraph, [...many, older]);
  expect(performance.now() - started).toBeLessThan(5000);
});

test("the reminder waits for a pause in typing, opens the note and can be hidden", () => {
  vi.useFakeTimers();
  const onOpen = vi.fn();
  const props = { notes: [other, older], noteId: null, onOpen };
  const view = render(<RemindsMe {...props} content="" />);
  view.rerender(<RemindsMe {...props} content={paragraph} />);
  act(() => vi.advanceTimersByTime(1400));
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(100));
  expect(screen.getByRole("complementary", { name: "This reminds me" })).toHaveTextContent("Call with the owner");
  click("Open");
  expect(onOpen).toHaveBeenCalledWith(older);
  click("Hide");
  view.rerender(<RemindsMe {...props} content={paragraph + " Also the geyser."} />);
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
});

test("opening a note does not search until something is typed", () => {
  vi.useFakeTimers();
  render(<RemindsMe content={paragraph} notes={[older]} noteId={null} />);
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
});
