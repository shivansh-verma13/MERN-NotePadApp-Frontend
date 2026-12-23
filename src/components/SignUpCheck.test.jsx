import { vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@testing-library/jest-dom/vitest";
import SignUp from "./SignUp";
import Privacy from "./Privacy";
import { useAuth } from "../context/AuthContext";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));

let widgets;
beforeEach(() => {
  widgets = [];
  window.turnstile = {
    render: vi.fn((_element, options) => widgets.push(options)),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  vi.stubEnv("REACT_APP_TURNSTILE_SITE_KEY", "made-up-site-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  delete window.turnstile;
});

const show = () => render(<MemoryRouter initialEntries={["/auth"]}><SignUp /></MemoryRouter>);
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = name => fireEvent.submit(screen.getByRole("form", { name }));
const refused = (status, data) => ({ response: { status, data } });

test("sign-up sends the token once and resets the widget", async () => {
  const register = vi.fn().mockRejectedValue(refused(403, { status: "accounts-full" }));
  useAuth.mockReturnValue({ register, isLoggedIn: false });
  show();
  await waitFor(() => expect(widgets).toHaveLength(1));
  expect(widgets[0]).toMatchObject({ sitekey: "made-up-site-key", action: "sign-up" });
  act(() => widgets[0].callback("token-1"));
  type("Name", "Owner");
  type("Username", "synthetic");
  type("Password", "test password");
  submit("Create account");
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign-up is full right now.");
  expect(register).toHaveBeenLastCalledWith("Owner", "synthetic", "test password", "token-1");
  expect(window.turnstile.reset).toHaveBeenCalledTimes(1);
  submit("Create account");
  await waitFor(() => expect(register).toHaveBeenCalledTimes(2));
  expect(register).toHaveBeenLastCalledWith("Owner", "synthetic", "test password");
});

test("an unavailable check does not claim an account may exist", async () => {
  useAuth.mockReturnValue({ register: vi.fn().mockRejectedValue(refused(503, { status: "turnstile-unavailable" })), isLoggedIn: false });
  show();
  submit("Create account");
  expect(await screen.findByRole("alert")).toHaveTextContent("The browser check is unavailable");
  expect(screen.getByRole("alert")).not.toHaveTextContent("may have been created");
});

test("sign-in shows the check only after the server asks for it", async () => {
  const login = vi.fn().mockRejectedValue(refused(401, { turnstile: "required" }));
  useAuth.mockReturnValue({ login, isLoggedIn: false });
  show();
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  type("Username", "synthetic");
  type("Password", "wrong password");
  expect(screen.queryByRole("group", { name: "Browser check" })).not.toBeInTheDocument();
  submit("Log in");
  await waitFor(() => expect(widgets.at(-1)?.action).toBe("sign-in"));
  expect(login).toHaveBeenLastCalledWith("synthetic", "wrong password");
  await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled());
  act(() => widgets.at(-1).callback("token-2"));
  submit("Log in");
  await waitFor(() => expect(login).toHaveBeenLastCalledWith("synthetic", "wrong password", undefined, "token-2"));
  await waitFor(() => expect(window.turnstile.reset).toHaveBeenCalled());
});

const busy = () => ({ response: { status: 429, headers: { "retry-after": "10" }, data: { status: "busy" } } });

function openLogin(login) {
  useAuth.mockReturnValue({ login, isLoggedIn: false });
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  type("Username", "synthetic");
  type("Password", "test password");
  return view;
}

test("under pressure, sign-in passes the check and carries on without another click", async () => {
  const login = vi.fn().mockRejectedValueOnce(refused(403, { status: "turnstile-required" })).mockResolvedValue(undefined);
  openLogin(login);
  submit("Log in");
  await waitFor(() => expect(widgets.at(-1)?.action).toBe("sign-in"));
  expect(screen.getByRole("status")).toHaveTextContent("Signing you in. One quick browser check first.");
  expect(screen.getByRole("button", { name: "Signing you in…" })).toBeDisabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  act(() => widgets.at(-1).callback("token-3"));
  await waitFor(() => expect(login).toHaveBeenLastCalledWith("synthetic", "test password", undefined, "token-3"));
  expect(login).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(screen.getByRole("status")).toBeEmptyDOMElement());
});

test("if the check cannot load, sign-in says so at once and can be tried again", async () => {
  vi.stubEnv("REACT_APP_TURNSTILE_SITE_KEY", "");
  const login = vi.fn().mockRejectedValue(refused(403, { status: "turnstile-required" }));
  openLogin(login);
  for (const times of [1, 2]) {
    submit("Log in");
    expect(await screen.findByRole("alert")).toHaveTextContent("Complete the browser check");
    await waitFor(() => expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled());
    expect(login).toHaveBeenCalledTimes(times);
  }
});

describe("a busy server", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const wait = ms => act(() => vi.advanceTimersByTimeAsync(ms));

  test("sign-in waits and tries again by itself, with a new token each time", async () => {
    const login = vi.fn().mockRejectedValueOnce(busy()).mockRejectedValueOnce(refused(403, { status: "turnstile-required" }))
      .mockRejectedValueOnce(busy()).mockResolvedValue(undefined);
    openLogin(login);
    submit("Log in");
    await wait(0);
    expect(screen.getByRole("status")).toHaveTextContent("Notes is busy right now. Signing you in as soon as there is room.");
    expect(login).toHaveBeenCalledTimes(1);
    await wait(10000);
    expect(login).toHaveBeenCalledTimes(2);
    act(() => widgets.at(-1).callback("token-4"));
    await wait(0);
    expect(login).toHaveBeenLastCalledWith("synthetic", "test password", undefined, "token-4");
    act(() => widgets.at(-1).callback("token-5"));
    await wait(10000);
    expect(login).toHaveBeenLastCalledWith("synthetic", "test password", undefined, "token-5");
    expect(login).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("sign-in gives up in the end, says why, and keeps the details", async () => {
    const login = vi.fn().mockRejectedValue(busy());
    openLogin(login);
    submit("Log in");
    await wait(60000);
    expect(screen.getByRole("alert")).toHaveTextContent("Notes is busy right now. Nothing was changed.");
    expect(screen.getByLabelText("Password")).toHaveValue("test password");
    const calls = login.mock.calls.length;
    expect(calls).toBeGreaterThanOrEqual(5);
    await wait(60000);
    expect(login).toHaveBeenCalledTimes(calls);
  });

  test("leaving the page stops the retries, and a slow reply is explained", async () => {
    const login = vi.fn().mockRejectedValue(busy());
    const view = openLogin(login);
    submit("Log in");
    await wait(0);
    view.unmount();
    await wait(60000);
    expect(login).toHaveBeenCalledTimes(1);

    openLogin(vi.fn(() => new Promise(() => {})));
    submit("Log in");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await wait(3000);
    expect(screen.getByRole("status")).toHaveTextContent("Signing you in. This is taking a little longer than usual.");
  });
});

test("without a site key nothing is rendered", () => {
  vi.stubEnv("REACT_APP_TURNSTILE_SITE_KEY", "");
  useAuth.mockReturnValue({ isLoggedIn: false });
  show();
  expect(screen.queryByRole("group", { name: "Browser check" })).not.toBeInTheDocument();
  expect(window.turnstile.render).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
});

test("the privacy page names no provider and points to the contact page", () => {
  useAuth.mockReturnValue({ isLoggedIn: false });
  const { container } = render(<MemoryRouter><Privacy /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1, name: "Privacy" })).toHaveFocus();
  expect(container).toContainHTML("href=\"/contact\"");
  expect(container.textContent).not.toMatch(/cloudflare|turnstile|mongo|netlify|render|\bAI\b/i);
});
