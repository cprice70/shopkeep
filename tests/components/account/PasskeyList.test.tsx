import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const passkey = vi.hoisted(() => ({
  listUserPasskeys: vi.fn(),
  addPasskey: vi.fn(),
  deletePasskey: vi.fn(),
  updatePasskey: vi.fn(),
}));
const signOut = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("@/lib/auth/client", () => ({ authClient: { passkey, signOut } }));
vi.mock("react-hot-toast", () => ({ default: toast }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import PasskeyList from "@/components/account/PasskeyList";

const laptop = { id: "pk1", name: "MacBook Touch ID", createdAt: "2026-11-22T15:00:00.000Z" };
const phone = { id: "pk2", name: "iPhone", createdAt: "2026-11-23T15:00:00.000Z" };
const STALE = { code: "SESSION_NOT_FRESH", status: 403, message: "Session is not fresh" };

function supportPasskeys(supported: boolean) {
  vi.stubGlobal("PublicKeyCredential", supported ? function PublicKeyCredential() {} : undefined);
}

beforeEach(() => {
  vi.clearAllMocks();
  supportPasskeys(true);
  passkey.listUserPasskeys.mockResolvedValue({ data: [laptop], error: null });
  passkey.addPasskey.mockResolvedValue({ data: {}, error: null });
  passkey.deletePasskey.mockResolvedValue({ data: {}, error: null });
  passkey.updatePasskey.mockResolvedValue({ data: {}, error: null });
  signOut.mockResolvedValue({ error: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PasskeyList", () => {
  it("lists each passkey with its name and the day it was added", async () => {
    passkey.listUserPasskeys.mockResolvedValue({ data: [laptop, phone], error: null });
    render(<PasskeyList />);
    expect(await screen.findByText("MacBook Touch ID")).toBeTruthy();
    expect(screen.getByText("iPhone")).toBeTruthy();
    expect(screen.getByText("Added Nov 22, 2026")).toBeTruthy();
  });

  it("says so when there are none yet", async () => {
    passkey.listUserPasskeys.mockResolvedValue({ data: [], error: null });
    render(<PasskeyList />);
    expect(await screen.findByText("You haven't added a passkey yet.")).toBeTruthy();
  });

  it("gives a passkey with no name a readable label", async () => {
    passkey.listUserPasskeys.mockResolvedValue({ data: [{ ...laptop, name: null }], error: null });
    render(<PasskeyList />);
    expect(await screen.findByText("Passkey")).toBeTruthy();
  });

  it("says so when the list can't be loaded", async () => {
    passkey.listUserPasskeys.mockResolvedValue({ data: null, error: { status: 500 } });
    render(<PasskeyList />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load your passkeys.");
  });

  it("adds a passkey named after the device, then lets the person rename it", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
    passkey.listUserPasskeys
      .mockResolvedValueOnce({ data: [laptop], error: null })
      .mockResolvedValue({ data: [laptop, { id: "pk9", name: "Mac", createdAt: "2026-11-24T15:00:00.000Z" }], error: null });
    render(<PasskeyList />);

    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));

    await waitFor(() => expect(passkey.addPasskey).toHaveBeenCalledWith({ name: "Mac" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Passkey added"));
    const input = (await screen.findByLabelText("Passkey name")) as HTMLInputElement;
    expect(input.value).toBe("Mac");
  });

  // The browser reports "dismissed" and "refused to show a prompt" the same way, so a
  // click that ends with no passkey always says so. It is not an error.
  it("says no passkey was added when the browser prompt ends without one", async () => {
    passkey.addPasskey.mockResolvedValue({
      data: null,
      error: { code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY", message: "Auth cancelled", status: 400 },
    });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    expect((await screen.findByRole("status")).textContent).toContain("No passkey was added. Try again when you're ready.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a passkey" })).toHaveProperty("disabled", false);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says the same when the browser prompt throws a cancel", async () => {
    passkey.addPasskey.mockRejectedValue(new DOMException("dismissed", "NotAllowedError"));
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    expect((await screen.findByRole("status")).textContent).toContain("No passkey was added.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears that note when the next try works", async () => {
    passkey.addPasskey
      .mockRejectedValueOnce(new DOMException("dismissed", "NotAllowedError"))
      .mockResolvedValue({ data: {}, error: null });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Passkey added"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers to sign in again when the session is too old to add a passkey", async () => {
    passkey.addPasskey.mockResolvedValue({ data: null, error: STALE });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Sign in again to change your passkeys.");
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));

    await waitFor(() => expect(signOut).toHaveBeenCalled());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/login?next=/dashboard/account"));
  });

  it("explains any other failure without the sign-in button", async () => {
    passkey.addPasskey.mockResolvedValue({ data: null, error: { code: "FAILED_TO_VERIFY_REGISTRATION", status: 400 } });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't add that passkey. Try again.");
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
  });

  it("replaces the add button when the browser can't create passkeys, and still lets them be removed", async () => {
    supportPasskeys(false);
    render(<PasskeyList />);
    expect(await screen.findByText(/This browser can't create passkeys\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a passkey" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove MacBook Touch ID" })).toBeTruthy();
  });

  it("renames a passkey with the trimmed name", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    fireEvent.change(screen.getByLabelText("Passkey name"), { target: { value: "  Shop iPad " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(passkey.updatePasskey).toHaveBeenCalledWith({ id: "pk1", name: "Shop iPad" }));
  });

  it("does not call the server for a blank name", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    fireEvent.change(screen.getByLabelText("Passkey name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name up to 60 characters.")).toBeTruthy();
    expect(passkey.updatePasskey).not.toHaveBeenCalled();
  });

  it("leaves the name alone when renaming is cancelled with Escape", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    const input = screen.getByLabelText("Passkey name");
    fireEvent.change(input, { target: { value: "Something else" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText("Passkey name")).toBeNull();
    expect(screen.getByText("MacBook Touch ID")).toBeTruthy();
    expect(passkey.updatePasskey).not.toHaveBeenCalled();
  });

  it("returns focus to the row's Rename button when renaming is cancelled with Escape", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    fireEvent.keyDown(screen.getByLabelText("Passkey name"), { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename MacBook Touch ID" })));
  });

  it("returns focus to the row's Rename button when Cancel is clicked", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename MacBook Touch ID" })));
  });

  it("returns focus to the row's Rename button after a rename is saved", async () => {
    passkey.listUserPasskeys
      .mockResolvedValueOnce({ data: [laptop], error: null })
      .mockResolvedValue({ data: [{ ...laptop, name: "Shop iPad" }], error: null });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename MacBook Touch ID" }));
    fireEvent.change(screen.getByLabelText("Passkey name"), { target: { value: "Shop iPad" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Shop iPad" })));
  });

  it("shows neither the add button nor the unsupported note until it knows what the browser can do", () => {
    const html = renderToString(<PasskeyList />);
    expect(html).not.toContain("Add a passkey");
    expect(html).not.toContain("can&#x27;t create passkeys");
    expect(html).not.toContain("can't create passkeys");
  });

  it("confirms before removing a passkey", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove MacBook Touch ID" }));
    expect(screen.getByRole("alertdialog", { name: "Remove this passkey?" })).toBeTruthy();
    expect(passkey.deletePasskey).not.toHaveBeenCalled();
  });

  it("removes once after confirming, even on a double click", async () => {
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove MacBook Touch ID" }));
    const confirm = screen.getByRole("button", { name: "Remove passkey" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(passkey.deletePasskey).toHaveBeenCalledTimes(1));
    expect(passkey.deletePasskey).toHaveBeenCalledWith({ id: "pk1" });
  });

  it("offers to sign in again when the session is too old to remove a passkey", async () => {
    passkey.deletePasskey.mockResolvedValue({ data: null, error: STALE });
    render(<PasskeyList />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove MacBook Touch ID" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove passkey" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Sign in again to change your passkeys.");
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeTruthy();
  });
});
