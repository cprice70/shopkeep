import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
const signInPasskey = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({
  authClient: { signIn: { email: signIn, passkey: signInPasskey }, sendVerificationEmail: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { LoginForm } from "@/app/(auth)/login/LoginForm";

/** What the browser can do: no passkeys, passkeys by button only, or passkeys in the email field's autofill too. */
function browser(support: "none" | "button" | "autofill" | "broken-autofill") {
  if (support === "none") {
    vi.stubGlobal("PublicKeyCredential", undefined);
    return;
  }
  const PublicKeyCredential = function PublicKeyCredential() {} as unknown as {
    isConditionalMediationAvailable?: () => Promise<boolean>;
  };
  if (support === "autofill") PublicKeyCredential.isConditionalMediationAvailable = async () => true;
  if (support === "broken-autofill") {
    PublicKeyCredential.isConditionalMediationAvailable = async () => {
      throw new Error("not available");
    };
  }
  vi.stubGlobal("PublicKeyCredential", PublicKeyCredential);
}

const PASSKEY_BUTTON = { name: "Sign in with a passkey" };
const NOT_USED = "No passkey was used. Try again or sign in with your password.";
/** What the passkey client returns when the person dismisses the browser prompt (seen in the app). */
const DISMISSED = { data: null, error: { code: "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY", message: "Auth cancelled", status: 400 } };
/** What it returns for a request that a newer one replaced. */
const SUPERSEDED = { data: null, error: { code: "ERROR_CEREMONY_ABORTED", message: "Auth cancelled", status: 400 } };
const autofillCalls = () => signInPasskey.mock.calls.filter(([options]) => options?.autoFill === true).length;

beforeEach(() => {
  vi.clearAllMocks();
  browser("button");
  signInPasskey.mockResolvedValue({ data: {}, error: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("LoginForm", () => {
  it("labels its fields and uses the shared input and button", () => {
    render(<LoginForm next="/dashboard" />);
    expect(screen.getByLabelText("Email").className).toContain("sk-input");
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("current-password");
    expect(screen.getByRole("button", { name: "Sign in" }).className).toContain("sk-btn--primary");
  });
  it("announces a failed sign-in with an icon and marks the password field", async () => {
    signIn.mockResolvedValue({ error: { message: "Invalid email or password" } });
    render(<LoginForm next="/dashboard" />);
    fillAndSubmit();
    expect((await screen.findByRole("alert")).querySelector("svg")).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("aria-invalid")).toBe("true");
  });
  it("disables the button while signing in", async () => {
    signIn.mockReturnValue(new Promise(() => {}));
    render(<LoginForm next="/dashboard" />);
    fillAndSubmit();
    expect(((await screen.findByRole("button", { name: /Signing in/ })) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("LoginForm with the authenticator app on", () => {
  it("goes to the code screen, keeping where the person was headed", async () => {
    signIn.mockResolvedValue({ data: { twoFactorRedirect: true }, error: null });
    render(<LoginForm next="/dashboard/orders?tab=open" />);
    fillAndSubmit();
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(`/second-step?next=${encodeURIComponent("/dashboard/orders?tab=open")}`)
    );
    expect(router.push).not.toHaveBeenCalledWith("/dashboard/orders?tab=open");
  });

  it("goes straight to next when no code is needed", async () => {
    signIn.mockResolvedValue({ data: { user: {} }, error: null });
    render(<LoginForm next="/dashboard/orders" />);
    fillAndSubmit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
  });

  it("never sends a passkey sign-in to the code screen", async () => {
    render(<LoginForm next="/dashboard/orders" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
    expect(router.push).toHaveBeenCalledTimes(1);
  });
});

describe("LoginForm passkey sign-in", () => {
  it("shows the passkey button when the browser supports passkeys", async () => {
    render(<LoginForm next="/dashboard" />);
    expect(await screen.findByRole("button", PASSKEY_BUTTON)).toBeTruthy();
  });

  it("hides the passkey button when it doesn't", async () => {
    browser("none");
    render(<LoginForm next="/dashboard" />);
    await screen.findByRole("button", { name: "Sign in" });
    expect(screen.queryByRole("button", PASSKEY_BUTTON)).toBeNull();
  });

  it("marks the email field for passkey autofill", () => {
    render(<LoginForm next="/dashboard" />);
    expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe("username webauthn");
  });

  it("signs in with a passkey and goes to next", async () => {
    render(<LoginForm next="/dashboard/orders" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
    expect(signInPasskey).toHaveBeenCalledWith();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("disables both buttons while a passkey sign-in is in flight", async () => {
    signInPasskey.mockReturnValue(new Promise(() => {}));
    render(<LoginForm next="/dashboard" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    await waitFor(() => expect(screen.getByRole("button", PASSKEY_BUTTON)).toHaveProperty("disabled", true));
    expect(screen.getByRole("button", { name: /^Signing in/ })).toHaveProperty("disabled", true);
  });

  // The browser reports "dismissed" and "refused to show a prompt at all" the same way,
  // so a click that ends with no passkey always says so. It is not an error.
  it("says no passkey was used when the prompt the person asked for ends without one", async () => {
    signInPasskey.mockResolvedValue(DISMISSED);
    render(<LoginForm next="/dashboard" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    expect((await screen.findByRole("status")).textContent).toContain(NOT_USED);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", PASSKEY_BUTTON)).toHaveProperty("disabled", false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("says the same when the prompt throws a cancel", async () => {
    signInPasskey.mockRejectedValue(new DOMException("dismissed", "NotAllowedError"));
    render(<LoginForm next="/dashboard" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    expect((await screen.findByRole("status")).textContent).toContain(NOT_USED);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the passkey is no longer registered, and leaves the password form usable", async () => {
    signInPasskey.mockResolvedValue({ data: null, error: { code: "PASSKEY_NOT_FOUND", status: 401 } });
    render(<LoginForm next="/dashboard" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "That passkey is no longer registered to an account. Sign in with your password."
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveProperty("disabled", false);
    // A passkey failure says nothing about the password, so the field isn't marked wrong.
    expect(screen.getByLabelText("Password").getAttribute("aria-invalid")).toBeNull();
  });

  it("gives a plain reason for any other passkey failure", async () => {
    signInPasskey.mockRejectedValue(new Error("network down"));
    render(<LoginForm next="/dashboard" />);
    fireEvent.click(await screen.findByRole("button", PASSKEY_BUTTON));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Couldn't sign in with that passkey. Try again or use your password."
    );
  });
});

describe("LoginForm passkey autofill", () => {
  it("starts on load when the browser can, once, even when React mounts the form twice", async () => {
    browser("autofill");
    signInPasskey.mockReturnValue(new Promise(() => {}));
    render(
      <StrictMode>
        <LoginForm next="/dashboard" />
      </StrictMode>
    );
    await waitFor(() => expect(signInPasskey).toHaveBeenCalledWith({ autoFill: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signInPasskey).toHaveBeenCalledTimes(1);
  });

  it("does not start when the browser can't", async () => {
    browser("button");
    render(<LoginForm next="/dashboard" />);
    await screen.findByRole("button", PASSKEY_BUTTON);
    expect(signInPasskey).not.toHaveBeenCalled();
  });

  it("stays quiet when the browser's own check fails", async () => {
    browser("broken-autofill");
    render(<LoginForm next="/dashboard" />);
    await screen.findByRole("button", PASSKEY_BUTTON);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signInPasskey).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves the form usable while it waits for a choice", async () => {
    browser("autofill");
    signInPasskey.mockReturnValue(new Promise(() => {}));
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(signInPasskey).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", PASSKEY_BUTTON)).toHaveProperty("disabled", false);
  });

  it("goes to next when a passkey is picked", async () => {
    browser("autofill");
    render(<LoginForm next="/dashboard/orders" />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
  });

  // Nobody asked for anything yet, so a failure to set autofill up is not theirs to see.
  it.each([
    ["the server is rate limiting", { data: null, error: { status: 429 } }],
    ["the server is down", { data: null, error: { status: 500, message: "Internal Server Error" } }],
    ["the prompt was dismissed", DISMISSED],
  ])("shows nothing on load when %s", async (_why, result) => {
    browser("autofill");
    signInPasskey.mockResolvedValue(result);
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(signInPasskey).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    // And it doesn't hammer the server by retrying on its own.
    expect(autofillCalls()).toBe(1);
  });

  it("shows nothing on load when the request throws", async () => {
    browser("autofill");
    signInPasskey.mockRejectedValue(new Error("offline"));
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(signInPasskey).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains a picked passkey the account no longer accepts, and offers autofill again", async () => {
    browser("autofill");
    signInPasskey
      .mockResolvedValueOnce({ data: null, error: { code: "PASSKEY_NOT_FOUND", status: 401 } })
      .mockReturnValue(new Promise(() => {}));
    render(<LoginForm next="/dashboard" />);
    expect((await screen.findByRole("alert")).textContent).toContain("That passkey is no longer registered to an account.");
    await waitFor(() => expect(autofillCalls()).toBe(2));
  });

  it("is offered again after a passkey prompt opened from the button ends without a passkey", async () => {
    browser("autofill");
    signInPasskey.mockImplementation((options?: { autoFill?: boolean }) =>
      options?.autoFill ? new Promise(() => {}) : Promise.resolve(DISMISSED)
    );
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(autofillCalls()).toBe(1));

    fireEvent.click(screen.getByRole("button", PASSKEY_BUTTON));

    await waitFor(() => expect(autofillCalls()).toBe(2));
  });

  it("ignores the result of a request that a newer one replaced", async () => {
    browser("autofill");
    let endFirstAutofill!: (value: unknown) => void;
    signInPasskey
      .mockReturnValueOnce(new Promise((resolve) => (endFirstAutofill = resolve)))
      .mockImplementation((options?: { autoFill?: boolean }) =>
        options?.autoFill ? new Promise(() => {}) : new Promise(() => {})
      );
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(autofillCalls()).toBe(1));

    fireEvent.click(screen.getByRole("button", PASSKEY_BUTTON));
    endFirstAutofill(SUPERSEDED);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    // The replaced request must not start another one behind the open prompt.
    expect(autofillCalls()).toBe(1);
  });

  // The server's sign-in challenge is short-lived; a tab left open would otherwise offer a passkey that can't work.
  it("is refreshed when the person comes back to a tab that has been open a while", async () => {
    browser("autofill");
    signInPasskey.mockReturnValue(new Promise(() => {}));
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    render(<LoginForm next="/dashboard" />);
    await waitFor(() => expect(autofillCalls()).toBe(1));

    now.mockReturnValue(1_000_000 + 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(autofillCalls()).toBe(1);

    now.mockReturnValue(1_000_000 + 5 * 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(autofillCalls()).toBe(2));
    now.mockRestore();
  });

  it("lets a password sign-in go ahead while autofill is still waiting", async () => {
    browser("autofill");
    signInPasskey.mockReturnValue(new Promise(() => {}));
    signIn.mockResolvedValue({ data: {}, error: null });
    render(<LoginForm next="/dashboard/orders" />);
    await waitFor(() => expect(signInPasskey).toHaveBeenCalled());

    fillAndSubmit();

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/orders"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
