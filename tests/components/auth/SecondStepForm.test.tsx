import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const twoFactor = vi.hoisted(() => ({ verifyTotp: vi.fn(), verifyBackupCode: vi.fn() }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { twoFactor } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { SecondStepForm } from "@/app/(auth)/second-step/SecondStepForm";

const CODE_FIELD = "6-digit code";

beforeEach(() => {
  vi.clearAllMocks();
  twoFactor.verifyTotp.mockResolvedValue({ data: {}, error: null });
  twoFactor.verifyBackupCode.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => cleanup());

function enter(value: string, label = CODE_FIELD) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("SecondStepForm", () => {
  it("asks for the code in a field phones and password managers can fill", () => {
    render(<SecondStepForm next="/dashboard" />);
    const field = screen.getByLabelText(CODE_FIELD);
    expect(field.getAttribute("inputmode")).toBe("numeric");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    expect(screen.getByText("Enter the 6-digit code from your authenticator app")).toBeTruthy();
  });

  it("sends the code without the spaces it was typed with, and goes to next", async () => {
    render(<SecondStepForm next="/dashboard/orders" />);
    enter("123 456");
    await waitFor(() => expect(twoFactor.verifyTotp).toHaveBeenCalledWith({ code: "123456", trustDevice: false }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("trusts the device when asked to", async () => {
    render(<SecondStepForm next="/dashboard" />);
    fireEvent.click(screen.getByLabelText("Trust this device for 30 days"));
    enter("123456");
    await waitFor(() => expect(twoFactor.verifyTotp).toHaveBeenCalledWith({ code: "123456", trustDevice: true }));
  });

  it("does not call the server for something that isn't six digits", async () => {
    render(<SecondStepForm next="/dashboard" />);
    enter("12345");
    expect(await screen.findByText("Enter the 6-digit code.")).toBeTruthy();
    expect(twoFactor.verifyTotp).not.toHaveBeenCalled();
  });

  it("explains a wrong code, clears the field and keeps the cursor in it", async () => {
    twoFactor.verifyTotp.mockResolvedValue({ data: null, error: { code: "INVALID_CODE", status: 401 } });
    render(<SecondStepForm next="/dashboard" />);
    enter("123456");
    expect((await screen.findByRole("alert")).textContent).toContain("That code didn't work. Check the app and try again.");
    const field = screen.getByLabelText(CODE_FIELD) as HTMLInputElement;
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("says to wait when the account is locked, not that the code was wrong", async () => {
    twoFactor.verifyTotp.mockResolvedValue({ data: null, error: { code: "ACCOUNT_TEMPORARILY_LOCKED", status: 403 } });
    render(<SecondStepForm next="/dashboard" />);
    enter("123456");
    expect((await screen.findByRole("alert")).textContent).toContain("Too many wrong codes. Wait 15 minutes and try again.");
  });

  it("sends the person back to sign in when the password step has lapsed", async () => {
    twoFactor.verifyTotp.mockResolvedValue({ data: null, error: { code: "INVALID_TWO_FACTOR_COOKIE", status: 401 } });
    render(<SecondStepForm next="/dashboard/orders" />);
    enter("123456");
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(`/login?again=1&next=${encodeURIComponent("/dashboard/orders")}`)
    );
  });

  it("disables the button while the code is being checked", async () => {
    twoFactor.verifyTotp.mockReturnValue(new Promise(() => {}));
    render(<SecondStepForm next="/dashboard" />);
    enter("123456");
    await waitFor(() => expect(screen.getByRole("button", { name: /Checking/ })).toHaveProperty("disabled", true));
  });

  it("gives a plain reason when the check itself fails", async () => {
    twoFactor.verifyTotp.mockRejectedValue(new Error("offline"));
    render(<SecondStepForm next="/dashboard" />);
    enter("123456");
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't check that code. Try again.");
  });

  describe("with a backup code", () => {
    function switchToBackup() {
      fireEvent.click(screen.getByRole("button", { name: "Use a backup code instead" }));
    }

    it("swaps to a backup-code field and back", () => {
      render(<SecondStepForm next="/dashboard" />);
      switchToBackup();
      expect(screen.getByLabelText("Backup code")).toBeTruthy();
      expect(screen.queryByLabelText(CODE_FIELD)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Use your authenticator app instead" }));
      expect(screen.getByLabelText(CODE_FIELD)).toBeTruthy();
    });

    it("sends the backup code as typed apart from surrounding spaces, with the trust choice", async () => {
      render(<SecondStepForm next="/dashboard" />);
      switchToBackup();
      fireEvent.click(screen.getByLabelText("Trust this device for 30 days"));
      enter("  aBcd-Efgh ", "Backup code");
      await waitFor(() => expect(twoFactor.verifyBackupCode).toHaveBeenCalledWith({ code: "aBcd-Efgh", trustDevice: true }));
      expect(twoFactor.verifyTotp).not.toHaveBeenCalled();
    });

    it("explains a backup code that was wrong or already used", async () => {
      twoFactor.verifyBackupCode.mockResolvedValue({ data: null, error: { code: "INVALID_BACKUP_CODE", status: 401 } });
      render(<SecondStepForm next="/dashboard" />);
      switchToBackup();
      enter("abcd-efgh", "Backup code");
      expect((await screen.findByRole("alert")).textContent).toContain("That backup code didn't work. Each one works once.");
    });

    it("does not call the server for an empty backup code", async () => {
      render(<SecondStepForm next="/dashboard" />);
      switchToBackup();
      enter("   ", "Backup code");
      expect(await screen.findByText("Enter one of your backup codes.")).toBeTruthy();
      expect(twoFactor.verifyBackupCode).not.toHaveBeenCalled();
    });
  });
});
