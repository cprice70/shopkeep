import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("react-hot-toast", () => ({ default: { error: toastError } }));
import SignOutButton from "@/components/SignOutButton";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("SignOutButton", () => {
  it("reports a failed sign-out as a toast, not a browser alert, and can be tried again", async () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    signOut.mockResolvedValue({ error: { message: "nope" } });
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't sign out. Please try again."));
    expect(alert).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Sign Out" }) as HTMLButtonElement).disabled).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });
  it("reports a thrown error the same way", async () => {
    signOut.mockRejectedValue(new Error("network"));
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't sign out. Please try again."));
  });
  it("goes to the login page after signing out", async () => {
    signOut.mockResolvedValue({ error: null });
    render(<SignOutButton />);
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
  });
  it("uses the shared small secondary button style unless given a class", () => {
    const { rerender } = render(<SignOutButton />);
    expect(screen.getByRole("button").className).toBe("sk-btn sk-btn--secondary sk-btn--sm");
    rerender(<SignOutButton className="custom" />);
    expect(screen.getByRole("button").className).toBe("custom");
  });
});
