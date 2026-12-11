import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const twoFactor = vi.hoisted(() => ({ enable: vi.fn(), verifyTotp: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { twoFactor } }));
import AuthenticatorSetup from "@/components/account/AuthenticatorSetup";

const URI = "otpauth://totp/ShopKeep:pat%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=ShopKeep";
const CODES = ["aaaa-1111", "bbbb-2222", "cccc-3333"];

beforeEach(() => {
  vi.clearAllMocks();
  twoFactor.enable.mockResolvedValue({ data: { totpURI: URI, backupCodes: CODES }, error: null });
  twoFactor.verifyTotp.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => cleanup());

async function givePassword(password = "correct-horse-battery") {
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

async function giveCode(code: string) {
  fireEvent.change(await screen.findByLabelText("6-digit code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
}

describe("AuthenticatorSetup", () => {
  it("starts by asking for the password, and shows no key or codes yet", () => {
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    expect(screen.getByLabelText("Your password")).toBeTruthy();
    expect(screen.queryByText("JBSW Y3DP EHPK 3PXP")).toBeNull();
    expect(screen.queryByText(CODES[0])).toBeNull();
  });

  it("explains a wrong password and stays on the first step", async () => {
    twoFactor.enable.mockResolvedValue({ data: null, error: { code: "INVALID_PASSWORD", status: 400 } });
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    await givePassword("wrong");
    expect((await screen.findByRole("alert")).textContent).toContain("That password isn't right.");
    expect(screen.getByLabelText("Your password")).toBeTruthy();
  });

  it("then shows a QR code drawn in the page and the same key as text", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    await givePassword();
    expect(twoFactor.enable).toHaveBeenCalledWith({ password: "correct-horse-battery" });

    const qr = (await screen.findByAltText("QR code to scan with your authenticator app")) as HTMLImageElement;
    await waitFor(() => expect(qr.src.startsWith("data:image/svg+xml")).toBe(true));
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    // The key never leaves the page to be drawn.
    expect(fetchSpy).not.toHaveBeenCalled();
    // Still no backup codes: the app isn't on until a code is accepted.
    expect(screen.queryByText(CODES[0])).toBeNull();
    fetchSpy.mockRestore();
  });

  it("does not call the server for something that isn't six digits", async () => {
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    await givePassword();
    await giveCode("12345");
    expect(await screen.findByText("Enter the 6-digit code.")).toBeTruthy();
    expect(twoFactor.verifyTotp).not.toHaveBeenCalled();
  });

  it("explains a wrong code and lets the person try again without starting over", async () => {
    twoFactor.verifyTotp.mockResolvedValueOnce({ data: null, error: { code: "INVALID_CODE", status: 401 } });
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    await givePassword();
    await giveCode("123456");
    expect((await screen.findByRole("alert")).textContent).toContain("That code didn't work. Check the app and try again.");
    await giveCode("654 321");
    await waitFor(() => expect(twoFactor.verifyTotp).toHaveBeenLastCalledWith({ code: "654321" }));
    expect(twoFactor.enable).toHaveBeenCalledTimes(1);
  });

  it("shows the backup codes once the code is accepted, and finishes only when the person says so", async () => {
    const onDone = vi.fn();
    render(<AuthenticatorSetup onDone={onDone} />);
    await givePassword();
    await giveCode("123456");

    for (const code of CODES) expect(await screen.findByText(code)).toBeTruthy();
    expect(screen.getByText(/Each code works once/)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("disables its buttons while waiting", async () => {
    twoFactor.enable.mockReturnValue(new Promise(() => {}));
    render(<AuthenticatorSetup onDone={vi.fn()} />);
    await givePassword();
    await waitFor(() => expect(screen.getByRole("button", { name: /Checking/ })).toHaveProperty("disabled", true));
  });
});
