import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../context/AuthContext";
import { getMessages, sendMessage } from "../helpers/contact";
import Contact from "./Contact";
import Inbox from "./Inbox";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../helpers/contact", () => ({ sendMessage: vi.fn(), getMessages: vi.fn(), deleteMessage: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const show = (page, auth = {}) => {
  useAuth.mockReturnValue(auth);
  render(<MemoryRouter>{page}</MemoryRouter>);
};
const write = text => fireEvent.change(screen.getByLabelText("Your message"), { target: { value: text } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send message" }));

describe("Contact us", () => {
  it("sends a signed-out visitor's message", async () => {
    sendMessage.mockResolvedValue();
    show(<Contact />);
    write("  A made-up question  ");
    send();
    expect((await screen.findByRole("status")).textContent).toContain("was sent");
    expect(sendMessage).toHaveBeenCalledWith("A made-up question", "");
  });

  it("keeps the words when sending fails", async () => {
    sendMessage.mockRejectedValue(new Error("offline"));
    show(<Contact />);
    write("Keep me");
    send();
    expect((await screen.findByRole("alert")).textContent).toContain("didn’t send");
    expect(screen.getByLabelText("Your message").value).toBe("Keep me");
  });
});

describe("Messages", () => {
  it("shows nothing and asks for nothing unless the account is the owner", () => {
    show(<Inbox />, { isOwner: false, status: "authenticated" });
    expect(screen.getByText("There’s nothing here for this account.")).toBeTruthy();
    expect(getMessages).not.toHaveBeenCalled();
  });

  it("lists messages for the owner as plain text", async () => {
    getMessages.mockResolvedValue({ total: 1, messages: [{ _id: "a", message: "<b>hello</b>", createdAt: "2026-01-01T00:00:00Z" }] });
    show(<Inbox />, { isOwner: true, status: "authenticated" });
    expect(await screen.findByText("<b>hello</b>")).toBeTruthy();
  });
});
