import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const twoFactor = vi.hoisted(() => ({ enable: vi.fn(), verifyTotp: vi.fn(), disable: vi.fn(), generateBackupCodes: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { twoFactor } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import AuthenticatorSettings from "@/components/account/AuthenticatorSettings";

const FRESH = ["dddd-4444", "eeee-5555"];

beforeEach(() => {
  vi.clearAllMocks();
  twoFactor.disable.mockResolvedValue({ data: {}, error: null });
  twoFactor.generateBackupCodes.mockResolvedValue({ data: { backupCodes: FRESH }, error: null });
});
afterEach(() => cleanup());

function confirmWithPassword(password = "correct-horse-battery") {
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
}

describe("AuthenticatorSettings when off", () => {
  it("says it is off and offers to turn it on", () => {
    render(<AuthenticatorSettings on={false} canTurnOff />);
    expect(screen.getByText("Off")).toBeTruthy();
    expect(screen.getByText("Asks for a 6-digit code when you sign in with your password.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show new codes" })).toBeNull();
  });

  it("opens setup, and re-reads the account when setup finishes", async () => {
    twoFactor.enable.mockResolvedValue({ data: { totpURI: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP", backupCodes: ["aaaa-1111"] }, error: null });
    twoFactor.verifyTotp.mockResolvedValue({ data: {}, error: null });
    render(<AuthenticatorSettings on={false} canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "correct-horse-battery" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("6-digit code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe("AuthenticatorSettings when on", () => {
  it("says it is on and shows no codes", () => {
    render(<AuthenticatorSettings on canTurnOff />);
    expect(screen.getByText("On")).toBeTruthy();
    expect(screen.queryByText(FRESH[0])).toBeNull();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("shows new backup codes after the password, replacing any shown before", async () => {
    render(<AuthenticatorSettings on canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Show new codes" }));
    expect(twoFactor.generateBackupCodes).not.toHaveBeenCalled();
    confirmWithPassword();
    await waitFor(() => expect(twoFactor.generateBackupCodes).toHaveBeenCalledWith({ password: "correct-horse-battery" }));
    for (const code of FRESH) expect(await screen.findByText(code)).toBeTruthy();
    expect(screen.getByText(/Your old codes no longer work/)).toBeTruthy();
  });

  it("changes nothing when the password prompt is cancelled", () => {
    render(<AuthenticatorSettings on canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(twoFactor.disable).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your password")).toBeNull();
  });

  it("turns off after the password and re-reads the account", async () => {
    render(<AuthenticatorSettings on canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    confirmWithPassword();
    await waitFor(() => expect(twoFactor.disable).toHaveBeenCalledWith({ password: "correct-horse-battery" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("Authenticator app turned off");
  });

  it("explains a wrong password and keeps the prompt open", async () => {
    twoFactor.disable.mockResolvedValue({ data: null, error: { code: "INVALID_PASSWORD", status: 400 } });
    render(<AuthenticatorSettings on canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    confirmWithPassword("wrong");
    expect((await screen.findByRole("alert")).textContent).toContain("That password isn't right.");
    expect(screen.getByLabelText("Your password")).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("tells an owner who must keep it on, instead of offering to turn it off", () => {
    render(<AuthenticatorSettings on canTurnOff={false} />);
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
    expect(screen.getByText("Owners must keep this on.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show new codes" })).toBeTruthy();
  });

  it("says owners must keep it on if the server refuses anyway", async () => {
    twoFactor.disable.mockResolvedValue({ data: null, error: { code: "OWNER_SECOND_STEP_REQUIRED", status: 403 } });
    render(<AuthenticatorSettings on canTurnOff />);
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    confirmWithPassword();
    expect((await screen.findByRole("alert")).textContent).toContain("Owners must keep this on.");
  });
});
