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

test("without a site key nothing is rendered", () => {
  vi.stubEnv("REACT_APP_TURNSTILE_SITE_KEY", "");
  useAuth.mockReturnValue({ isLoggedIn: false });
  show();
  expect(screen.queryByRole("group", { name: "Browser check" })).not.toBeInTheDocument();
  expect(window.turnstile.render).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
});

test("the privacy page names no provider and marks the missing contact", () => {
  useAuth.mockReturnValue({ isLoggedIn: false });
  const { container } = render(<MemoryRouter><Privacy /></MemoryRouter>);
  expect(screen.getByRole("heading", { level: 1, name: "Privacy" })).toHaveFocus();
  expect(container).toHaveTextContent("[contact address]");
  expect(container.textContent).not.toMatch(/cloudflare|turnstile|mongo|netlify|render|\bAI\b/i);
});
