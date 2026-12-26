import { vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { AuthProvider, useAuth } from "./AuthContext";
import { checkAuth, userLogin, userLogout } from "../helpers/api-communicators";

vi.mock("../helpers/api-communicators", () => ({ checkAuth: vi.fn(), userLogin: vi.fn(), userLogout: vi.fn(), userSignUp: vi.fn() }));
function Harness() {
  const auth = useAuth();
  return <><p role="status">{auth.status}:{auth.username}</p><p>{auth.waking ? "waking" : ""}</p><button onClick={auth.refreshAuth}>Retry</button><button onClick={() => auth.login("synthetic", "test password")}>Login</button><button onClick={auth.logout}>Logout</button></>;
}
afterEach(() => vi.resetAllMocks());

test("session stays loading until authentication resolves", async () => {
  let resolve;
  checkAuth.mockReturnValue(new Promise(done => { resolve = done; }));
  render(<AuthProvider><Harness /></AuthProvider>);
  expect(screen.getByRole("status")).toHaveTextContent("loading:");
  await act(async () => resolve({ name: "Synthetic Owner" }));
  expect(screen.getByRole("status")).toHaveTextContent("authenticated:Synthetic Owner");
});

test("401 is anonymous, infrastructure failure remains retryable", async () => {
  checkAuth.mockRejectedValueOnce({ response: { status: 401 } }).mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce({ name: "Synthetic Owner" });
  render(<AuthProvider><Harness /></AuthProvider>);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("anonymous:"));
  fireEvent.click(screen.getByText("Retry"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("error:"));
  fireEvent.click(screen.getByText("Retry"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("authenticated:Synthetic Owner"));
});

test("a stale startup request cannot overwrite login; logout clears in-memory session", async () => {
  let reject;
  checkAuth.mockReturnValue(new Promise((_resolve, fail) => { reject = fail; }));
  userLogin.mockResolvedValue({ name: "Synthetic Owner" });
  userLogout.mockResolvedValue({ message: "User logged out" });
  render(<AuthProvider><Harness /></AuthProvider>);
  fireEvent.click(screen.getByText("Login"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("authenticated:Synthetic Owner"));
  await act(async () => reject({ response: { status: 401 } }));
  expect(screen.getByRole("status")).toHaveTextContent("authenticated:Synthetic Owner");
  fireEvent.click(screen.getByText("Logout"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("anonymous:"));
});

const step = ms => act(async () => vi.advanceTimersByTimeAsync(ms));

test("a sleeping server is retried, with a waking flag, before anything is shown as an error", async () => {
  vi.useFakeTimers();
  try {
    checkAuth.mockRejectedValueOnce({}).mockRejectedValueOnce({ response: { status: 502 } }).mockResolvedValueOnce({ name: "Synthetic Owner" });
    render(<AuthProvider><Harness /></AuthProvider>);
    await step(0);
    expect(screen.getByRole("status")).toHaveTextContent("loading:");
    expect(screen.getByText("waking")).toBeVisible();
    await step(6000);
    expect(screen.getByRole("status")).toHaveTextContent("authenticated:Synthetic Owner");
    expect(screen.queryByText("waking")).toBeNull();
    expect(checkAuth).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});

test("retrying gives up after a while, and never retries a signed-out answer", async () => {
  vi.useFakeTimers();
  try {
    checkAuth.mockRejectedValue({ response: { status: 503 } });
    render(<AuthProvider><Harness /></AuthProvider>);
    await step(90000);
    expect(screen.getByRole("status")).toHaveTextContent("error:");
    const tries = checkAuth.mock.calls.length;
    await step(60000);
    expect(checkAuth).toHaveBeenCalledTimes(tries);
    checkAuth.mockReset();
    checkAuth.mockRejectedValue({ response: { status: 401 } });
    fireEvent.click(screen.getByText("Retry"));
    await step(10000);
    expect(screen.getByRole("status")).toHaveTextContent("anonymous:");
    expect(checkAuth).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

test("a failed sign-in does not abandon a check that was still waiting", async () => {
  checkAuth.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce({ response: { status: 401 } });
  userLogin.mockRejectedValue({ response: { status: 401 } });
  const Attempt = () => {
    const auth = useAuth();
    return <><p role="status">{auth.status}</p><button onClick={() => auth.login("synthetic", "test password").catch(() => {})}>Login</button></>;
  };
  render(<AuthProvider><Attempt /></AuthProvider>);
  fireEvent.click(screen.getByText("Login"));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("anonymous"));
});
