import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: vi.fn() } }));
vi.mock("@/components/account/AuthenticatorSetup", () => ({
  default: ({ onDone }: { onDone: () => void }) => (
    <button type="button" onClick={onDone}>
      finish setup
    </button>
  ),
}));
vi.mock("@/components/account/PasskeyList", () => ({ default: () => <div>passkey list</div> }));
import { AccountSetup } from "@/app/(auth)/account-setup/AccountSetup";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("AccountSetup", () => {
  it("explains why owners need this and offers setup, not a way past it", () => {
    render(<AccountSetup next="/dashboard" />);
    expect(screen.getByRole("heading", { name: "Protect your business" })).toBeTruthy();
    expect(screen.getByText(/owner accounts need a second step at sign-in/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "finish setup" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByText("passkey list")).toBeNull();
  });

  it("always offers Sign Out", () => {
    render(<AccountSetup next="/dashboard" />);
    expect(screen.getByRole("button", { name: /Sign Out/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "finish setup" }));
    expect(screen.getByRole("button", { name: /Sign Out/i })).toBeTruthy();
  });

  it("offers a passkey once setup is done, and continues to where the owner was going", () => {
    render(<AccountSetup next="/dashboard/orders" />);
    fireEvent.click(screen.getByRole("button", { name: "finish setup" }));

    expect(screen.getByText("You're protected.")).toBeTruthy();
    expect(screen.getByText("passkey list")).toBeTruthy();
    expect(screen.getByText(/skip the code next time/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(router.push).toHaveBeenCalledWith("/dashboard/orders");
    expect(router.refresh).toHaveBeenCalled();
  });
});
