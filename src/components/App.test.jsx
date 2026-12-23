import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import { noteDocument, readNoteDocument } from "../helpers/note-formatting";
import { useAuth } from "../context/AuthContext";
import { createNote, deleteUserNote, getAllUserNotes, updateUserNote } from "../helpers/api-communicators";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../helpers/api-communicators", () => ({
  getAllUserNotes: vi.fn(),
  getResearchCapability: vi.fn(),
  createNote: vi.fn(),
  deleteUserNote: vi.fn(),
  updateUserNote: vi.fn(),
}));
const { mockNavigate, route } = vi.hoisted(() => ({ mockNavigate: vi.fn(), route: { search: '' } }));
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => route,
  useBlocker: () => ({ state: "unblocked" }),
}));

beforeAll(() => {
  // jsdom does not implement the range geometry used to scroll to selections.
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

afterEach(() => { route.search = ''; vi.resetAllMocks(); });

const fixtures = [
  { _id: "synthetic-a", title: "Travel plans", content: "Book the train" },
  { _id: "synthetic-b", title: "Groceries", content: "Buy TRAIL mix" },
  { _id: "synthetic-c", title: "Literal [draft]", content: "Unpublished ideas" },
];

const added = { _id: "synthetic-d", title: "Budget", content: "Expenses" };
const conflict = { response: { status: 409, data: { code: "NOTE_CONFLICT" } } };
const button = name => screen.getByRole("button", { name });
const status = name => screen.getByRole("status", { name });
const noteList = () => within(screen.getByRole("list", { name: "Your notes" }));
const body = () => screen.getByLabelText("Content", { exact: true });
const title = () => screen.getByLabelText("Title", { exact: true });
const click = name => fireEvent.click(button(name));
const type = (field, value) => {
  if (field.editor) act(() => field.editor.commands.setContent(noteDocument(value)));
  else fireEvent.change(field, { target: { value } });
};

function authenticated() {
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner" });
}

async function showNotes(notes = fixtures) {
  authenticated();
  getAllUserNotes.mockResolvedValueOnce({ userNotes: notes });
  const rendered = render(<App />);
  await screen.findByRole("searchbox", { name: "Search notes" });
  return rendered;
}

function startNote(note = added) {
  click("New note");
  type(title(), note.title);
  type(body(), note.content);
}

function confirm(action) {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: action }));
}

async function startConflict() {
  type(body(), "Retained owner draft");
  click("Save note");
  await screen.findByRole("alert");
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

test("loading is distinct from an empty library and ignores a response after unmount", async () => {
  authenticated();
  const read = deferred();
  getAllUserNotes.mockReturnValueOnce(read.promise);
  const { unmount } = render(<App />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading your notes");
  const editor = screen.getByRole("region", { name: "Note editor" });
  expect(editor).toHaveAttribute("aria-busy", "true");
  expect(editor.querySelector(".notes-editor-skeleton")).toHaveAttribute("aria-hidden", "true");
  expect(editor.querySelectorAll(".notes-editor-skeleton-ruled .notes-skeleton-block")).toHaveLength(4);
  expect(screen.queryByRole("list", { name: "Your notes" })).not.toBeInTheDocument();
  expect(screen.queryByText(/No notes yet/)).not.toBeInTheDocument();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "New note" })).not.toBeInTheDocument();
  unmount();
  await act(async () => read.resolve({ userNotes: fixtures }));
});

test("failed reads show a retry that can recover to an empty library", async () => {
  authenticated();
  getAllUserNotes.mockRejectedValueOnce(new Error("Synthetic outage")).mockResolvedValueOnce({ userNotes: [] });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  expect(screen.queryByText(/No notes yet/)).not.toBeInTheDocument();
  click("Retry loading notes");
  expect(await screen.findByText("No notes yet.")).toBeVisible();
  expect(status("Notes shown")).toHaveTextContent("0 of 0 notes shown");
  expect(screen.queryByText("Loading your notes…")).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Note editor" })).toHaveAttribute("aria-busy", "false");
  expect(getAllUserNotes).toHaveBeenCalledTimes(2);
});

test("a malformed library response shows the retry state", async () => {
  authenticated();
  getAllUserNotes.mockResolvedValueOnce({ userNotes: null }).mockResolvedValueOnce({ userNotes: fixtures });
  render(<App />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your notes could not be loaded");
  click("Retry loading notes");
  expect(await screen.findByRole("heading", { name: fixtures[0].title })).toBeVisible();
});

test("search matches title and content without case, treats symbols literally and clears", async () => {
  await showNotes();
  const search = screen.getByRole("searchbox", { name: "Search notes" });
  type(search, "  TRA  ");
  expect(noteList().getAllByRole("listitem")).toHaveLength(2);
  expect(status("Notes shown")).toHaveTextContent("2 of 3 notes shown");
  type(search, "[draft]");
  expect(noteList().getByRole("button", { name: "Literal [draft]" })).toBeVisible();
  expect(noteList().queryByRole("button", { name: "Travel plans" })).not.toBeInTheDocument();
  type(search, "missing");
  expect(screen.getByText(/No notes match/)).toBeVisible();
  expect(screen.queryByText(/No notes yet/)).not.toBeInTheDocument();
  click("Clear search");
  expect(search).toHaveValue("");
  expect(search).toHaveFocus();
  expect(status("Notes shown")).toHaveTextContent("3 of 3 notes shown");
  expect(getAllUserNotes).toHaveBeenCalledTimes(1);
});

test("creation retains the filter, selects the saved note and keeps its title as a heading", async () => {
  await showNotes();
  createNote.mockResolvedValueOnce({ notes: [...fixtures, added] });
  const search = screen.getByRole("searchbox");
  type(search, "train");
  startNote();
  expect(title()).toHaveFocus();
  click("Save note");
  expect(await screen.findByRole("heading", { name: "Budget" })).toBeVisible();
  expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  expect(status("Save status")).toHaveTextContent("Saved");
  expect(status("Notes shown")).toHaveTextContent("1 of 4 notes shown");
  expect(search).toHaveValue("train");
  expect(createNote).toHaveBeenCalledWith("Budget", "Expenses", expect.stringMatching(/^\d{13}\.[a-f\d-]{36}$/i));
  click("Clear search");
  expect(noteList().getByRole("button", { name: "Budget" })).toHaveAttribute("aria-current", "true");
});

test("filtered edit and deletion use the selected note ID and recompute results", async () => {
  await showNotes();
  const edited = fixtures.map(note => note._id === "synthetic-b" ? { ...note, content: "Buy milk" } : note);
  updateUserNote.mockResolvedValueOnce({ notes: edited });
  deleteUserNote.mockResolvedValueOnce({ userNotes: edited.slice(0, 2) });
  const search = screen.getByRole("searchbox");
  type(search, "trail");
  click("Groceries");
  type(body(), "Buy milk");
  click("Save note");
  await screen.findByText(/No notes match/);
  expect(updateUserNote).toHaveBeenCalledWith("Buy milk", "synthetic-b", 0);
  type(search, "[draft]");
  click("Literal [draft]");
  click("Delete note");
  confirm("Delete note");
  await waitFor(() => expect(status("Notes shown")).toHaveTextContent("0 of 2 notes shown"));
  expect(deleteUserNote).toHaveBeenCalledWith("synthetic-c", 0);
});

test("notes wait for session restoration without redirect or a premature API call", () => {
  useAuth.mockReturnValue({ status: "loading", isLoggedIn: false, username: "" });
  render(<App />);
  expect(screen.getByRole("main")).toContainElement(screen.getByRole("status"));
  expect(screen.getByRole("status")).toHaveTextContent("Checking your session");
  expect(screen.getByRole("main").querySelector(".notes-session-loading-rule")).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByText("Loading your notes…")).not.toBeInTheDocument();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(getAllUserNotes).not.toHaveBeenCalled();
});

test("session failure shows retry; anonymous session redirects", () => {
  const refreshAuth = vi.fn();
  useAuth.mockReturnValue({ status: "error", isLoggedIn: false, username: "", refreshAuth });
  const { rerender } = render(<App />);
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to check your session");
  click("Retry session check");
  expect(refreshAuth).toHaveBeenCalledOnce();
  expect(mockNavigate).not.toHaveBeenCalled();
  useAuth.mockReturnValue({ status: "anonymous", isLoggedIn: false, username: "" });
  rerender(<App />);
  expect(mockNavigate).toHaveBeenCalledWith("/auth", { replace: true });
  expect(getAllUserNotes).not.toHaveBeenCalled();
});

test("a delayed create rejects duplicate saves and overlapping note actions, with search kept usable", async () => {
  await showNotes();
  const creation = deferred();
  createNote.mockReturnValueOnce(creation.promise);
  deleteUserNote.mockResolvedValueOnce({ userNotes: [...fixtures.slice(1), added] });
  startNote();
  const form = screen.getByRole("form", { name: "Create note" });
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(createNote).toHaveBeenCalledTimes(1);
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Expenses");
  expect(button("Saving…")).toBeDisabled();
  expect(status("Save status")).toHaveClass("notes-save-in-progress");
  expect(status("Save status").querySelector(".notes-loading-indicator")).toHaveAttribute("aria-hidden", "true");
  expect(button("New note")).toBeDisabled();
  expect(button("Travel plans")).toBeDisabled();
  type(screen.getByRole("searchbox"), "Travel");
  await act(async () => creation.resolve({ notes: [...fixtures, added] }));
  click("Travel plans");
  click("Delete note");
  confirm("Delete note");
  await waitFor(() => expect(status("Notes shown")).toHaveTextContent("0 of 3 notes shown"));
  expect(deleteUserNote).toHaveBeenCalledTimes(1);
  expect(updateUserNote).not.toHaveBeenCalled();
});

test("a pending delete blocks opening other notes and a failure keeps the draft", async () => {
  await showNotes();
  const deletion = deferred();
  deleteUserNote.mockReturnValueOnce(deletion.promise).mockResolvedValueOnce({ userNotes: fixtures.slice(1) });
  type(body(), "Keep this draft");
  const newNote = button("New note");
  const anotherNote = button("Groceries");
  const saveNote = button("Save note");
  click("Delete note");
  confirm("Delete note");
  expect(newNote).toBeDisabled();
  expect(anotherNote).toBeDisabled();
  expect(saveNote).toBeDisabled();
  fireEvent.submit(body().closest("form"));
  expect(updateUserNote).not.toHaveBeenCalled();
  expect(deleteUserNote).toHaveBeenCalledTimes(1);
  await act(async () => deletion.reject(new Error("Synthetic outage")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t confirm the delete");
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Keep this draft");
  expect(button("Save note")).toBeEnabled();
  click("Delete note");
  confirm("Delete note");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Travel plans" })).not.toBeInTheDocument());
});

test("pending edits block overlapping writes and failed updates can retry with the same draft and revision", async () => {
  await showNotes([{ ...fixtures[0], revision: 4 }, ...fixtures.slice(1)]);
  const editing = deferred();
  const edited = { ...fixtures[0], content: "Keep my changes", revision: 5 };
  updateUserNote.mockReturnValueOnce(editing.promise).mockResolvedValueOnce({ notes: [edited, ...fixtures.slice(1)] });
  type(body(), edited.content);
  click("Save note");
  expect(button("Delete note")).toBeDisabled();
  expect(button("New note")).toBeDisabled();
  expect(button("Groceries")).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Edit note" }));
  expect(createNote).not.toHaveBeenCalled();
  expect(deleteUserNote).not.toHaveBeenCalled();
  expect(updateUserNote).toHaveBeenCalledTimes(1);
  await act(async () => editing.reject(new Error("Synthetic outage")));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here");
  expect(readNoteDocument(body().editor.state.doc).content).toBe(edited.content);
  expect(body()).toHaveAttribute("aria-readonly", "false");
  click("Save note");
  await waitFor(() => expect(status("Save status")).toHaveTextContent("Saved"));
  expect(updateUserNote.mock.calls).toEqual([[edited.content, edited._id, 4], [edited.content, edited._id, 4]]);
});

test.each(["before", "after"])("older owner responses %s a newer save cannot expose notes or clear its guard", async order => {
  const { rerender } = await showNotes();
  const oldCreation = deferred();
  const newCreation = deferred();
  const own = { _id: "new-owner-note", title: "New owner draft", content: "Synthetic content" };
  getAllUserNotes.mockResolvedValueOnce({ userNotes: [] });
  createNote.mockReturnValueOnce(oldCreation.promise).mockReturnValueOnce(newCreation.promise);
  startNote();
  click("Save note");
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Other synthetic owner" });
  rerender(<App />);
  await screen.findByText("No notes yet.");
  startNote(own);
  click("Save note");
  if (order === "before") await act(async () => oldCreation.resolve({ notes: fixtures }));
  expect(noteList().queryByRole("button", { name: "Travel plans" })).not.toBeInTheDocument();
  expect(button("Saving…")).toBeDisabled();
  expect(createNote).toHaveBeenCalledTimes(2);
  await act(async () => newCreation.resolve({ notes: [own] }));
  if (order === "after") await act(async () => oldCreation.resolve({ notes: fixtures }));
  expect(noteList().queryByRole("button", { name: "Travel plans" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: own.title })).toBeVisible();
  expect(status("Save status")).toHaveTextContent("Saved");
});

test("workspace forwards the same create key after uncertainty and through a failed auth retry", async () => {
  await showNotes();
  createNote.mockRejectedValueOnce(new Error("response lost after commit"))
    .mockRejectedValueOnce({ response: { status: 401, data: { message: "Authentication required" } } })
    .mockResolvedValueOnce({ notes: [...fixtures, added] });
  startNote();
  click("Save note");
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t confirm the save");
  const first = createNote.mock.calls[0];
  expect(first[2]).toMatch(/^\d{13}\.[a-f\d-]{36}$/i);
  expect(title()).toHaveAttribute("readonly");
  expect(body()).toHaveAttribute("aria-readonly", "true");
  expect(readNoteDocument(body().editor.state.doc).content).toBe(added.content);
  click("Save note");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Your session expired"));
  expect(body()).toHaveAttribute("aria-readonly", "true");
  click("Save note");
  expect(await screen.findByText("Note saved.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: added.title })).not.toBeInTheDocument();
  expect(createNote.mock.calls).toEqual([first, first, first]);
  expect(noteList().getAllByRole("button", { name: added.title })).toHaveLength(1);
});

test("an uncertain create replay never guesses an identical note as the created note", async () => {
  await showNotes();
  const identicalOtherNote = { ...added, _id: "another-session-note" };
  createNote.mockRejectedValueOnce(new Error("response lost after commit"))
    .mockResolvedValueOnce({ notes: [...fixtures, identicalOtherNote] });
  startNote();
  click("Save note");
  await screen.findByRole("alert");
  click("Save note");
  expect(await screen.findByText("Note saved.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: added.title })).not.toBeInTheDocument();
  expect(noteList().getByRole("button", { name: added.title })).toBeVisible();
});

test("same-title notes expose distinct bounded previews even with maximum whitespace content", async () => {
  await showNotes([
    { _id: "first", title: "Same title", content: "A" + " ".repeat(19998) + "Z" },
    { _id: "second", title: "Same title", content: "A different note\nWith another line" },
  ]);
  const rows = noteList().getAllByRole("button", { name: "Same title" });
  expect(rows[0]).toHaveAccessibleDescription("A");
  expect(rows[1]).toHaveAccessibleDescription("A different note, With another line");
  expect(rows[0].querySelector("span").textContent.length).toBeLessThanOrEqual(200);
  type(body(), "Editing should not process unbounded previews");
  expect(rows[0]).toHaveAccessibleDescription("A");
});

test("a definitive create rejection allows correction and gives the next save a fresh key", async () => {
  await showNotes();
  const corrected = { ...added, content: "Corrected draft" };
  createNote.mockRejectedValueOnce({ response: { status: 409 } }).mockResolvedValueOnce({ notes: [...fixtures, corrected] });
  startNote();
  click("Save note");
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t add the note");
  expect(body()).toHaveAttribute("aria-readonly", "false");
  type(body(), corrected.content);
  click("Save note");
  await screen.findByRole("heading", { name: added.title });
  expect(createNote.mock.calls[1][1]).toBe(corrected.content);
  expect(createNote.mock.calls[1][2]).not.toBe(createNote.mock.calls[0][2]);
});

test.each(["create", "edit"])("a full library keeps the draft and says why on %s", async kind => {
  await showNotes();
  const full = { response: { status: 409, data: { code: "LIBRARY_FULL", message: "Your library is full (1,000,000 characters). Shorten or delete a note first." } } };
  createNote.mockRejectedValueOnce(full);
  updateUserNote.mockRejectedValueOnce(full);
  if (kind === "create") startNote();
  else type(body(), "A much longer draft");
  click("Save note");
  expect(await screen.findByRole("alert")).toHaveTextContent("Your library is full (1,000,000 characters). Shorten or delete a note first. Your draft is still here.");
  expect(body()).toHaveTextContent(kind === "create" ? added.content : "A much longer draft");
  expect(button("Save note")).toBeEnabled();
});

test("blank and partial drafts never reach the create API", async () => {
  await showNotes();
  click("New note");
  expect(button("Save note")).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Create note" }));
  type(body(), "Has content but no title");
  click("Save note");
  expect(screen.getByRole("alert")).toHaveTextContent("Add a title");
  type(title(), "Has a title but no content");
  type(body(), "  ");
  click("Save note");
  expect(screen.getByRole("alert")).toHaveTextContent("Write something");
  expect(createNote).not.toHaveBeenCalled();
});

test("stale delete submits the loaded revision and keeps the note visible", async () => {
  await showNotes([{ ...fixtures[0], revision: 7 }]);
  deleteUserNote.mockRejectedValueOnce(conflict);
  click("Delete note");
  confirm("Delete note");
  expect(await screen.findByRole("alert")).toHaveTextContent("Delete didn’t go through");
  expect(deleteUserNote).toHaveBeenCalledWith("synthetic-a", 7);
  expect(screen.getByRole("heading", { name: "Travel plans" })).toBeVisible();
  expect(getAllUserNotes).toHaveBeenCalledTimes(1);
});

test("a stale edit pins the loaded revision, leaves a selectable draft and prevents blind retry", async () => {
  await showNotes([{ ...fixtures[0], revision: 4 }]);
  updateUserNote.mockRejectedValueOnce(conflict);
  await startConflict();
  expect(screen.getByRole("alert")).toHaveTextContent("Compare the saved version");
  expect(updateUserNote).toHaveBeenCalledWith("Retained owner draft", "synthetic-a", 4);
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Retained owner draft");
  expect(body()).toHaveAttribute("aria-readonly", "true");
  expect(body()).not.toBeDisabled();
  expect(button("Save note")).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Edit note" }));
  expect(updateUserNote).toHaveBeenCalledOnce();
  expect(getAllUserNotes).toHaveBeenCalledOnce();
});

test("a second edit starts from the saved content and submits the new revision", async () => {
  await showNotes([{ ...fixtures[0], revision: 4 }, fixtures[1]]);
  const savedNote = { ...fixtures[0], content: "Saved edit", revision: 5 };
  updateUserNote.mockResolvedValueOnce({ notes: [savedNote, fixtures[1]] })
    .mockResolvedValueOnce({ notes: [{ ...savedNote, content: "Second edit", revision: 6 }, fixtures[1]] });
  type(body(), savedNote.content);
  click("Save note");
  await waitFor(() => expect(status("Save status")).toHaveTextContent("Saved"));
  click("Groceries");
  click("Travel plans");
  expect(readNoteDocument(body().editor.state.doc).content).toBe(savedNote.content);
  type(body(), "Second edit");
  click("Save note");
  await waitFor(() => expect(updateUserNote).toHaveBeenLastCalledWith("Second edit", "synthetic-a", 5));
});

test("conflict comparison preserves the library, keeps the draft, and requires an explicit choice", async () => {
  const original = { ...fixtures[0], revision: 4 };
  const latest = { ...original, title: "Remote title", content: "Remote content", revision: 5 };
  await showNotes([original]);
  getAllUserNotes.mockResolvedValueOnce({ userNotes: [latest] });
  updateUserNote.mockRejectedValueOnce(conflict).mockResolvedValueOnce({
    notes: [{ ...latest, content: "Combined by owner", revision: 6 }],
  });
  await startConflict();
  click("See the newer version");
  const savedContent = await screen.findByLabelText("Latest saved content");
  expect(savedContent).toHaveValue("Remote content");
  expect(savedContent).toHaveAttribute("readonly");
  expect(screen.getByRole("region", { name: "Latest saved note" })).toHaveTextContent("Remote title");
  expect(noteList().getByRole("button", { name: original.title })).toHaveTextContent("Book the train");
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Retained owner draft");
  expect(button("Save note")).toBeDisabled();
  expect(updateUserNote).toHaveBeenCalledOnce();
  expect(getAllUserNotes.mock.calls[1][0].aborted).toBe(false);
  click("Continue editing my draft");
  expect(body()).toHaveFocus();
  expect(body()).toHaveAttribute("aria-readonly", "false");
  expect(updateUserNote).toHaveBeenCalledOnce();
  type(body(), "Combined by owner");
  click("Save note");
  expect(await screen.findByRole("heading", { name: "Remote title" })).toBeVisible();
  expect(updateUserNote).toHaveBeenLastCalledWith("Combined by owner", "synthetic-a", 5);
});

test("a second conflict locks the current draft and requires a fresh comparison", async () => {
  const original = { ...fixtures[0], revision: 4 };
  await showNotes([original]);
  getAllUserNotes.mockResolvedValueOnce({ userNotes: [{ ...original, content: "Remote edit", revision: 5 }] })
    .mockResolvedValueOnce({ userNotes: [{ ...original, content: "Even newer edit", revision: 6 }] });
  updateUserNote.mockRejectedValue(conflict);
  await startConflict();
  click("See the newer version");
  await screen.findByLabelText("Latest saved content");
  click("Continue editing my draft");
  type(body(), "Manually combined changes");
  click("Save note");
  await waitFor(() => expect(button("Save note")).toBeDisabled());
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Manually combined changes");
  expect(screen.queryByLabelText("Latest saved content")).not.toBeInTheDocument();
  click("See the newer version");
  expect(await screen.findByLabelText("Latest saved content")).toHaveValue("Even newer edit");
  expect(updateUserNote).toHaveBeenLastCalledWith("Manually combined changes", "synthetic-a", 5);
  expect(button("Save note")).toBeDisabled();
});

test.each([
  ["deleted", { userNotes: [] }, /no longer available/],
  ["malformed revision", { userNotes: [{ ...fixtures[0], revision: -1 }] }, /could not be loaded/],
  ["malformed content", { userNotes: [{ ...fixtures[0], content: null, revision: 5 }] }, /could not be loaded/],
  ["malformed library", { userNotes: null }, /could not be loaded/],
])("a %s comparison keeps the workspace and draft intact", async (_label, response, message) => {
  await showNotes([{ ...fixtures[0], revision: 4 }]);
  getAllUserNotes.mockResolvedValueOnce(response);
  updateUserNote.mockRejectedValueOnce(conflict);
  await startConflict();
  click("See the newer version");
  await screen.findByText(message);
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Retained owner draft");
  expect(button("Save note")).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Continue editing my draft" })).not.toBeInTheDocument();
  expect(updateUserNote).toHaveBeenCalledOnce();
});

test("a failed comparison can be retried explicitly while the draft stays locked", async () => {
  await showNotes([{ ...fixtures[0], revision: 4 }]);
  getAllUserNotes.mockRejectedValueOnce(new Error("Synthetic outage")).mockResolvedValueOnce({ userNotes: [] });
  updateUserNote.mockRejectedValueOnce(conflict);
  await startConflict();
  click("See the newer version");
  await screen.findByText(/latest note could not be loaded/);
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Retained owner draft");
  click("See the newer version");
  await screen.findByText(/no longer available/);
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Retained owner draft");
  expect(button("Save note")).toBeDisabled();
});

test.each(["switching notes", "unmounting", "changing owners"])("comparison blocks duplicate reads and aborts when %s", async action => {
  const view = await showNotes([{ ...fixtures[0], revision: 4 }, fixtures[1]]);
  const comparison = deferred();
  getAllUserNotes.mockReturnValueOnce(comparison.promise).mockResolvedValueOnce({ userNotes: [] });
  updateUserNote.mockRejectedValueOnce(conflict);
  await startConflict();
  click("See the newer version");
  expect(button("Loading latest note…")).toBeDisabled();
  click("Loading latest note…");
  expect(getAllUserNotes).toHaveBeenCalledTimes(2);
  const signal = getAllUserNotes.mock.calls[1][0];
  if (action === "switching notes") {
    click("Groceries");
    confirm("Discard changes");
  } else if (action === "unmounting") {
    view.unmount();
  } else {
    useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Different owner" });
    view.rerender(<App />);
    await screen.findByText("No notes yet.");
  }
  expect(signal.aborted).toBe(true);
  await act(async () => comparison.resolve({ userNotes: [{ ...fixtures[0], content: "Private old content", revision: 5 }] }));
  expect(screen.queryByDisplayValue("Private old content")).not.toBeInTheDocument();
});

test("going back to the list keeps or discards a new draft according to the user's choice", async () => {
  await showNotes();
  startNote();
  click("Back to all notes");
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Discard unsaved changes?");
  confirm("Keep editing");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(title()).toHaveValue(added.title);
  expect(readNoteDocument(body().editor.state.doc).content).toBe(added.content);
  click("Back to all notes");
  confirm("Discard changes");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("searchbox")).toHaveFocus();
  expect(createNote).not.toHaveBeenCalled();
  expect(screen.queryByRole("form", { name: "Create note" })).not.toBeInTheDocument();
});

test("choosing another note warns and never autosaves the current edit", async () => {
  await showNotes();
  type(body(), "Stay in this note");
  click("Groceries");
  confirm("Keep editing");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Stay in this note");
  click("Groceries");
  confirm("Discard changes");
  expect(await screen.findByRole("heading", { name: "Groceries" })).toBeVisible();
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Buy TRAIL mix");
  expect(updateUserNote).not.toHaveBeenCalled();
});

test("a reload warns while an unsaved draft exists and stops warning after a save", async () => {
  await showNotes();
  updateUserNote.mockResolvedValueOnce({ notes: [{ ...fixtures[0], content: "New body" }, ...fixtures.slice(1)] });
  type(body(), "New body");
  const unsaved = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unsaved);
  expect(unsaved.defaultPrevented).toBe(true);
  click("Save note");
  await waitFor(() => expect(status("Save status")).toHaveTextContent("Saved"));
  const saved = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(saved);
  expect(saved.defaultPrevented).toBe(false);
});

test("canceling delete keeps the note and sends no request", async () => {
  await showNotes();
  click("Delete note");
  expect(screen.getByRole("dialog", { name: "Delete this note?" })).toBeVisible();
  confirm("Keep note");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(readNoteDocument(body().editor.state.doc).content).toBe(fixtures[0].content);
  expect(deleteUserNote).not.toHaveBeenCalled();
});

const folioFixtures = [
  { _id: "launch", title: "Launch outline", content: "Start the pilot with five customers.", revision: 2 },
  { _id: "research", title: "Interview record", content: "Five customers volunteered for the pilot.", revision: 2 },
  { _id: "staffing", title: "Staffing", content: "Pilot onboarding lead is unassigned.", revision: 2 },
];

async function traceInterview() {
  fireEvent.click(await screen.findByRole("button", { name: "Find similar notes to Launch outline" }));
  fireEvent.click(screen.getByText("0 selected notes"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Interview record" }));
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  return screen.getByRole("region", { name: "Sources" });
}

test("trace verifies and highlights an exact saved passage, leaves the note draft intact and preserves pins across views", async () => {
  authenticated();
  getAllUserNotes.mockResolvedValue({ userNotes: folioFixtures });
  render(<App />);
  type(await screen.findByLabelText("Content"), "Unsaved launch draft");
  const sources = await traceInterview();
  expect(within(sources).getAllByRole("heading", { level: 3 })).toHaveLength(1);
  expect(within(sources).getByText("Matched words: five, customers, pilot")).toBeVisible();
  fireEvent.click(within(sources).getByRole("button", { name: "Pin quote" }));
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  const original = await screen.findByRole("region", { name: "Interview record" });
  expect(within(original).getByText("Five customers volunteered for the pilot.").tagName).toBe("MARK");
  expect(within(original).getByRole("heading")).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "All notes" }));
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Unsaved launch draft");
  fireEvent.click(screen.getByRole("button", { name: "Find in notes" }));
  expect(screen.getByRole("button", { name: "Remove pin" })).toBeVisible();
  expect(getAllUserNotes).toHaveBeenCalledTimes(2);
});

test.each([
  ["changed", { userNotes: [{ ...folioFixtures[1], revision: 3 }] }, /This source changed/],
  ["deleted", { userNotes: [folioFixtures[0]] }, /no longer available/],
])("a %s research source never opens a cached quote as the original", async (label, response, message) => {
  authenticated();
  getAllUserNotes.mockResolvedValueOnce({ userNotes: folioFixtures }).mockResolvedValueOnce(response);
  render(<App />);
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  expect(await within(sources).findByText(message)).toBeVisible();
  expect(screen.queryByText("Original saved note")).not.toBeInTheDocument();
});

test("a failed verification can be retried and does not show a cached original", async () => {
  authenticated();
  getAllUserNotes.mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockRejectedValueOnce(new Error("synthetic temporary failure"))
    .mockResolvedValueOnce({ userNotes: folioFixtures });
  render(<App />);
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  expect(await within(sources).findByRole("alert")).toHaveTextContent("Try opening it again");
  expect(screen.queryByText("Original saved note")).not.toBeInTheDocument();
  fireEvent.click(within(sources).getByRole("button", { name: "Retry opening source" }));
  expect(await screen.findByText("Original saved note")).toBeVisible();
});

test.each([
  { status: "anonymous", isLoggedIn: false, username: "" },
  { status: "authenticated", isLoggedIn: true, username: "Synthetic owner", sessionVersion: 2 },
])("research clears and discards a late verification at a session boundary ($status)", async replacement => {
  authenticated();
  const refresh = deferred();
  getAllUserNotes.mockReset().mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockReturnValueOnce(refresh.promise).mockResolvedValue({ userNotes: [] });
  const { rerender } = render(<App />);
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Pin quote" }));
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  const signal = getAllUserNotes.mock.calls[1][0];
  useAuth.mockReturnValue(replacement);
  rerender(<App />);
  expect(signal.aborted).toBe(true);
  await act(async () => refresh.resolve({ userNotes: folioFixtures }));
  if (replacement.isLoggedIn) {
    await screen.findByText(/No notes yet/);
    fireEvent.click(screen.getByRole("button", { name: "Find in notes" }));
    expect(screen.getByText("Pin passages you want to compare.")).toBeVisible();
  }
  expect(screen.queryByText("Original saved note")).not.toBeInTheDocument();
  expect(screen.queryByText("Interview record")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Remove pin" })).not.toBeInTheDocument();
});

test("replacing a search cancels an in-flight source open and ignores its late response", async () => {
  authenticated();
  const refresh = deferred();
  getAllUserNotes.mockReset().mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockReturnValueOnce(refresh.promise);
  render(<App />);
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  const signal = getAllUserNotes.mock.calls[1][0];
  fireEvent.change(screen.getByLabelText("Words to find"), { target: { value: "satellites" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(signal.aborted).toBe(true);
  await act(async () => refresh.resolve({ userNotes: folioFixtures }));
  expect(within(sources).getByText(/No passages shared/)).toBeVisible();
  expect(screen.queryByText("Original saved note")).not.toBeInTheDocument();
});

test("research source refresh cannot introduce an unrelated ID into an already mounted notebook", async () => {
  authenticated();
  getAllUserNotes.mockReset().mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockResolvedValueOnce({ userNotes: [...folioFixtures, { _id: "unseen", title: "Unseen source", content: "pilot" }] });
  render(<App />);
  await traceInterview();
  fireEvent.click(screen.getByRole("button", { name: "Refresh notes" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh notes" })).toBeEnabled());
  fireEvent.click(screen.getByText("1 selected note", { selector: "summary" }));
  expect(screen.queryByRole("checkbox", { name: "Unseen source" })).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Interview record" })).toBeChecked();
});

test("the submitted question titles the folio and an evidence citation focuses its source", async () => {
  authenticated();
  getAllUserNotes.mockResolvedValue({ userNotes: folioFixtures });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Find similar notes to Launch outline" }));
  expect(screen.getByRole("heading", { name: "Find in notes", level: 1 })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Select notes" }));
  expect(screen.getByText("0 selected notes", { selector: "summary" })).toHaveFocus();
  fireEvent.click(screen.getByRole("checkbox", { name: "Interview record" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Staffing" }));
  const questionInput = screen.getByLabelText("Words to find");
  fireEvent.change(questionInput, { target: { value: "Did we commit to launching the pilot?" } });
  fireEvent.submit(screen.getByRole("form", { name: "Search" }));
  const title = screen.getByRole("heading", { name: questionInput.value, level: 1 });
  expect(title).toHaveFocus();
  fireEvent.change(questionInput, { target: { value: "Where is staffing listed?" } });
  expect(title).toHaveTextContent("Did we commit to launching the pilot?");

  const evidence = screen.getByRole("region", { name: "2 passages found by keyword" });
  fireEvent.click(within(evidence).getByRole("link", { name: /Source \d: Interview record/ }));
  expect(screen.getByRole("heading", { name: "Interview record" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Write a summary" }));
  expect(screen.getByRole("textbox", { name: "Your summary" })).toHaveFocus();
});

test("a 401 verification rechecks auth and hides source text and titles", async () => {
  const refreshAuth = vi.fn();
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner", refreshAuth });
  getAllUserNotes.mockReset().mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockRejectedValueOnce({ response: { status: 401 } });
  render(<App />);
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Pin quote" }));
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  await waitFor(() => expect(refreshAuth).toHaveBeenCalledTimes(1));
  expect(within(sources).queryByRole("heading", { name: "Interview record" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Other source" })).not.toBeInTheDocument();
  expect(screen.queryByText("Original saved note")).not.toBeInTheDocument();
});

test("a disjoint library pauses research without touching a dirty Notes draft", async () => {
  const refreshAuth = vi.fn();
  useAuth.mockReturnValue({ status: "authenticated", isLoggedIn: true, username: "Synthetic owner", refreshAuth });
  getAllUserNotes.mockReset().mockResolvedValueOnce({ userNotes: folioFixtures })
    .mockResolvedValueOnce({ userNotes: [{ _id: "replacement", title: "Replacement source", content: "pilot" }] });
  render(<App />);
  type(await screen.findByLabelText("Content"), "Keep my research notes.");
  const sources = await traceInterview();
  fireEvent.click(within(sources).getByRole("button", { name: "Pin quote" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Your summary" }), { target: { value: "My prior conclusion" } });
  fireEvent.click(within(sources).getByRole("button", { name: "Open original" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("before reloading the page");
  expect(screen.queryByRole("region", { name: "Sources" })).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue("My prior conclusion")).not.toBeInTheDocument();
  expect(screen.queryByText("Replacement source")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Return to notes" }));
  expect(readNoteDocument(body().editor.state.doc).content).toBe("Keep my research notes.");
  fireEvent.click(screen.getByRole("button", { name: "Find in notes" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Find in notes is paused");
  expect(screen.queryByRole("button", { name: "Remove pin" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Refresh notes" })).not.toBeInTheDocument();
  expect(refreshAuth).not.toHaveBeenCalled();
  expect(createNote).not.toHaveBeenCalled();
  expect(updateUserNote).not.toHaveBeenCalled();
  expect(deleteUserNote).not.toHaveBeenCalled();
  expect(getAllUserNotes).toHaveBeenCalledTimes(2);
});

test("formatting saves with exact text offsets and survives reopening a note", async () => {
  const formatted = { ...fixtures[0], revision: 1, formatting: [
    { start: 0, end: 4, bold: true, italic: true, underline: true, color: "#205c49" },
  ] };
  updateUserNote.mockResolvedValueOnce({ notes: [formatted, ...fixtures.slice(1)] });
  await showNotes();
  act(() => body().editor.commands.setTextSelection({ from: 1, to: 5 }));
  click("Bold");
  click("Italic");
  click("Underline");
  click("Text color");
  click("Forest");

  await waitFor(() => expect(button("Save note")).toBeEnabled());
  click("Save note");
  await waitFor(() => expect(updateUserNote).toHaveBeenCalledWith(formatted.content, formatted._id, 0, formatted.formatting));
  await waitFor(() => expect(status("Save status")).toHaveTextContent("Saved"));

  fireEvent.click(noteList().getByRole("button", { name: fixtures[1].title }));
  fireEvent.click(noteList().getByRole("button", { name: fixtures[0].title }));
  const styled = body().querySelector('span[data-note-color="#205c49"]');
  expect(styled).toHaveTextContent("Book");
  expect(body().querySelector("strong")).toHaveTextContent("Book");
  expect(body().querySelector("em")).toHaveTextContent("Book");
  expect(body().querySelector("u")).toHaveTextContent("Book");
  expect(readNoteDocument(body().editor.state.doc).content).toBe(formatted.content);
});

test("the PDF sources trigger opens a separate panel and closes without submitting the note", async () => {
  await showNotes();
  click("Travel plans");
  const trigger = button("Add from a PDF");
  const panel = document.getElementById(trigger.getAttribute("aria-controls"));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(panel).toHaveAttribute("hidden");

  fireEvent.click(trigger.querySelector(".pdf-sources-caret"));
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("region", { name: "Add from a PDF" })).toBe(panel);
  expect(screen.getByLabelText("Choose PDF")).toBeVisible();
  expect(panel).not.toContainElement(trigger);
  expect(button("Add from a PDF")).toBe(trigger);

  const close = button("Close PDF panel");
  close.focus();
  fireEvent.click(close);
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(panel).toHaveAttribute("hidden");

  fireEvent.click(trigger);
  expect(panel).toBeVisible();
  fireEvent.click(trigger);
  expect(panel).not.toBeVisible();
  expect(createNote).not.toHaveBeenCalled();
  expect(updateUserNote).not.toHaveBeenCalled();
});

test("meeting-note links select a matching note from the signed-in library", async () => {
  route.search = "?note=synthetic-b";
  await showNotes();
  expect(screen.getByRole("heading", { name: "Groceries" })).toBeVisible();
});

test("meeting-note links cannot pull a note outside the signed-in library", async () => {
  route.search = "?note=not-in-library";
  await showNotes();
  expect(screen.getByRole("heading", { name: "Travel plans" })).toBeVisible();
});
