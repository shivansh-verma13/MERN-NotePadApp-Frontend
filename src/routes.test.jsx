import { vi } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { routes, createNotesRoutes } from "./routes";
import { AuthProvider } from "./context/AuthContext";
import { checkAuth, getAllUserNotes, userLogin, userLogout } from "./helpers/api-communicators";

vi.mock("./helpers/api-communicators", () => ({
  checkAuth: vi.fn(), getAllUserNotes: vi.fn(), getResearchCapability: vi.fn(),
  userLogin: vi.fn(), userLogout: vi.fn(), userSignUp: vi.fn(),
}));

let router;
function open(path) {
  router = createMemoryRouter(routes, { initialEntries: Array.isArray(path) ? path : [path] });
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
  return router;
}
beforeEach(() => {
  vi.resetAllMocks();
  getAllUserNotes.mockResolvedValue({ userNotes: [] });
});
afterEach(() => { cleanup(); router?.dispose(); });

test("a direct notes route waits for restored auth before reading private notes", async () => {
  let restore;
  checkAuth.mockReturnValue(new Promise(resolve => { restore = resolve; }));
  open("/notes");
  expect(screen.getByRole("status")).toHaveTextContent("Checking your session");
  expect(router.state.location.pathname).toBe("/notes");
  expect(getAllUserNotes).not.toHaveBeenCalled();
  await act(async () => restore({ name: "Synthetic Owner" }));
  expect(await screen.findByLabelText("Account for Synthetic Owner")).toBeVisible();
  await waitFor(() => expect(getAllUserNotes).toHaveBeenCalledTimes(1));
});

test("anonymous deep links replace the protected history entry with auth", async () => {
  checkAuth.mockRejectedValue({ response: { status: 401 } });
  open("/notes");
  expect(await screen.findByRole("form", { name: "Create account" })).toBeVisible();
  expect(router.state.location.pathname).toBe("/auth");
  expect(screen.queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
  expect(router.state.historyAction).toBe("REPLACE");
  expect(getAllUserNotes).not.toHaveBeenCalled();
});

test("session service failure stays on notes and retry restores the same route", async () => {
  checkAuth.mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValueOnce({ name: "Synthetic Owner" });
  open("/notes");
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to check your session");
  expect(router.state.location.pathname).toBe("/notes");
  expect(getAllUserNotes).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry session check" }));
  expect(await screen.findByLabelText("Account for Synthetic Owner")).toBeVisible();
  expect(router.state.location.pathname).toBe("/notes");
});

test("actual login and logout navigate between auth and protected notes", async () => {
  checkAuth.mockRejectedValue({ response: { status: 401 } });
  userLogin.mockResolvedValue({ name: "Synthetic Owner" });
  userLogout.mockResolvedValue({ message: "Logged out" });
  open("/auth");
  await waitFor(() => expect(checkAuth).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Username" }), { target: { value: "synthetic" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic password" } });
  fireEvent.submit(screen.getByRole("form", { name: "Log in" }));
  expect(await screen.findByLabelText("Account for Synthetic Owner")).toBeVisible();
  expect(userLogin).toHaveBeenCalledWith("synthetic", "synthetic password");
  expect(router.state.location.pathname).toBe("/notes");
  fireEvent.click(screen.getByLabelText("Account for Synthetic Owner"));
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(await screen.findByRole("form", { name: "Create account" })).toBeVisible();
  expect(userLogout).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe("/auth");
});

test("restored users visiting auth are sent to their notes", async () => {
  checkAuth.mockResolvedValue({ name: "Synthetic Owner" });
  open("/auth");
  expect(await screen.findByLabelText("Account for Synthetic Owner")).toBeVisible();
  expect(router.state.location.pathname).toBe("/notes");
});

test.each(["/", "/unknown/nested/path"])("public route %s retains the landing fallback", async path => {
  checkAuth.mockRejectedValue({ response: { status: 401 } });
  open(path);
  await waitFor(() => expect(checkAuth).toHaveBeenCalledTimes(1));
  expect(router.state.location.pathname).toBe(path);
  expect(screen.queryByRole("form", { name: "Create account" })).not.toBeInTheDocument();
  expect(screen.getByRole("banner")).toBeVisible();
  expect(getAllUserNotes).not.toHaveBeenCalled();
});

test("storage events invalidate an open research session before a same-name owner is restored", async () => {
  const original = { _id: "previous-private-note", revision: 1, title: "Previous owner notes", content: "Previous owner’s interview notes on the pilot." };
  const current = { _id: "new-private-note", revision: 1, title: "New owner notes", content: "New owner’s work log." };
  let resolveVerification;
  let restoreSecond;
  checkAuth.mockResolvedValueOnce({ name: "Synthetic Owner" }).mockReturnValueOnce(new Promise(resolve => { restoreSecond = resolve; }));
  let switchedOwner = false;
  getAllUserNotes.mockImplementation(signal => {
    if (signal) return new Promise(resolve => { resolveVerification = resolve; });
    return Promise.resolve({ userNotes: [switchedOwner ? current : original] });
  });
  open("/notes");
  await waitFor(() => expect(getAllUserNotes).toHaveBeenCalled(), { timeout: 5000 });
  fireEvent.click(await screen.findByRole("button", { name: "Find in notes" }, { timeout: 5000 }));
  fireEvent.click(screen.getByText("0 selected notes"));
  fireEvent.click(screen.getByRole("checkbox", { name: original.title }));
  fireEvent.change(screen.getByLabelText("Words to find"), { target: { value: "pilot" } });
  fireEvent.click(screen.getByRole("button", { name: "Find passages" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin quote" }));
  fireEvent.click(within(screen.getByRole("region", { name: "Sources" })).getByRole("button", { name: "Open original" }));
  const [signal] = getAllUserNotes.mock.calls.find(([signal]) => signal);
  switchedOwner = true;
  act(() => {
    const key = "notes.session-epoch";
    const newValue = "synthetic-other-tab-epoch";
    window.localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
  });
  expect(screen.getByRole("status")).toHaveTextContent("Checking your session");
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText(original.title)).not.toBeInTheDocument();
  await act(async () => {
    resolveVerification({ userNotes: [original] });
    restoreSecond({ name: "Synthetic Owner" });
  });
  expect(await screen.findByRole("heading", { name: current.title })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Find in notes" }));
  expect(screen.queryByText(original.title)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Remove pin" })).not.toBeInTheDocument();
}, 15_000);

test("browser back can keep an unsaved note or explicitly discard it", async () => {
  checkAuth.mockResolvedValue({ name: "Synthetic Owner" });
  open(["/", "/notes"]);
  fireEvent.click(await screen.findByRole("button", { name: "New note" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Unsaved title" } });
  await act(async () => router.navigate(-1));
  let prompt = screen.getByRole("dialog", { name: "Discard unsaved changes?" });
  fireEvent.click(within(prompt).getByRole("button", { name: "Keep editing" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(router.state.location.pathname).toBe("/notes");
  expect(screen.getByLabelText("Title")).toHaveValue("Unsaved title");
  await act(async () => router.navigate(-1));
  prompt = screen.getByRole("dialog", { name: "Discard unsaved changes?" });
  fireEvent.click(within(prompt).getByRole("button", { name: "Discard changes" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(screen.queryByDisplayValue("Unsaved title")).not.toBeInTheDocument();
});

test("development popup entry signs into Notes in place and keeps the proof until explicit save", async () => {
  checkAuth.mockRejectedValue({response:{status:401}});
  userLogin.mockResolvedValue({name:"Fictional Notes Owner"});
  const meetingOrigin="https://meeting.test", proof="fictional_proof_entry_route_123";
  const browser=new EventTarget();
  browser.opener={postMessage:vi.fn()};
  browser.location={origin:"https://notes.test"};
  const api=vi.fn()
    .mockResolvedValueOnce({status:401,ok:false})
    .mockResolvedValueOnce({status:200,ok:true,body:{
      notesAccount:"Fictional Notes Owner",draft:{title:"Moon-sail plan",body:"Test the fictional equipment.",sources:[]},
      expiresAt:"2028-01-01T00:00:00Z",
    }})
    .mockResolvedValueOnce({status:200,ok:true,body:{noteId:"fictional",url:"/notes?note=fictional"}});
  router=createMemoryRouter(createNotesRoutes({meetingExport:{meetingOrigin,browser,api}}),{initialEntries:["/export/meeting"]});
  render(<AuthProvider><RouterProvider router={router}/></AuthProvider>);
  await waitFor(()=>expect(browser.opener.postMessage).toHaveBeenCalledWith({type:"notes-export:ready"},meetingOrigin));
  const event=Object.assign(new Event("message"),{origin:meetingOrigin,source:browser.opener,data:{type:"notes-export:request",proof}});
  await act(async()=>browser.dispatchEvent(event));
  expect(await screen.findByRole("form",{name:"Sign in to Notes"})).toBeVisible();
  fireEvent.change(screen.getByLabelText("Notes username"),{target:{value:"fictional"}});
  fireEvent.change(screen.getByLabelText("Notes password"),{target:{value:"fictional-notes-password"}});
  fireEvent.submit(screen.getByRole("form",{name:"Sign in to Notes"}));
  expect(await screen.findByText("Fictional Notes Owner")).toBeVisible();
  expect(router.state.location.pathname).toBe("/export/meeting");
  expect(router.state.location.search).toBe("");
  expect(userLogin).toHaveBeenCalledWith("fictional","fictional-notes-password");
  expect(api.mock.calls).toEqual([["preview",proof],["preview",proof]]);
  expect(browser.opener.postMessage).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:"Confirm save"}));
  expect(await screen.findByRole("link",{name:"Open saved note"})).toHaveAttribute("href","/notes?note=fictional");
  expect(api.mock.calls[2]).toEqual(["confirm",proof]);
  expect(browser.opener.postMessage).toHaveBeenLastCalledWith({type:"notes-export:result",outcome:"saved"},meetingOrigin);
});

test("default Notes routes do not mount the recap export pilot", async ()=>{
  checkAuth.mockRejectedValue({response:{status:401}});
  open("/export/meeting");
  expect(await screen.findByRole("banner")).toBeVisible();
  expect(screen.queryByRole("heading",{name:"Save a VideoMeet recap to Notes"})).not.toBeInTheDocument();
});
