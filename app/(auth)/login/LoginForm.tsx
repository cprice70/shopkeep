"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage, type AuthClientError } from "@/lib/auth/errors";
import { isPasskeyCancel, passkeysSupported } from "@/lib/passkey-support";

const PASSKEY_FALLBACK = "Couldn't sign in with that passkey. Try again or use your password.";
const PASSKEY_NOT_USED = "No passkey was used. Try again or sign in with your password.";
/** Server answers that can only follow a passkey being picked. */
const PICKED_AND_REFUSED = new Set(["PASSKEY_NOT_FOUND", "AUTHENTICATION_FAILED"]);
const AUTOFILL_REFRESH_MS = 4 * 60 * 1000;

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // A passkey failure says nothing about the password, so it must not mark that field wrong.
  const [passwordRejected, setPasswordRejected] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  // Shown when a passkey prompt the person asked for ends without a passkey. Not an error.
  const [passkeyNote, setPasskeyNote] = useState<string | null>(null);

  // Passkey autofill: a request that waits, possibly for minutes, until the person
  // picks a passkey from the email field's suggestions.
  const mounted = useRef(false);
  const autofillSupported = useRef(false);
  const autofillStarted = useRef(false);
  /** Goes up whenever a newer passkey request replaces the waiting one, so the old one's result is ignored. */
  const autofillRun = useRef(0);
  const autofillStartedAt = useRef(0);
  const busy = useRef(false);

  function enter() {
    router.push(next);
    router.refresh();
  }

  function showPasskeyError(error: AuthClientError | null) {
    setPasswordRejected(false);
    setError(authErrorMessage(error, PASSKEY_FALLBACK));
  }

  /**
   * Starts (or restarts) the waiting autofill request. Nobody has asked for
   * anything when it runs, so it only speaks up once a passkey was actually
   * picked and the account turned it down.
   */
  async function startAutofill() {
    if (!autofillSupported.current) return;
    const run = ++autofillRun.current;
    autofillStartedAt.current = Date.now();

    let result: { error: AuthClientError | null };
    try {
      result = await authClient.signIn.passkey({ autoFill: true });
    } catch {
      return;
    }
    if (run !== autofillRun.current || !mounted.current) return;
    if (!result.error) return enter();
    if (!PICKED_AND_REFUSED.has(result.error.code ?? "")) return;

    showPasskeyError(result.error);
    void startAutofill();
  }

  useEffect(() => {
    mounted.current = true;
    // Checked after mount: the server render can't know what the browser supports.
    if (passkeysSupported()) {
      setPasskeyAvailable(true);
      // The ref keeps strict mode's second mount from starting a second request.
      if (!autofillStarted.current) {
        autofillStarted.current = true;
        void (async () => {
          try {
            autofillSupported.current = (await window.PublicKeyCredential.isConditionalMediationAvailable?.()) === true;
          } catch {
            autofillSupported.current = false;
          }
          void startAutofill();
        })();
      }
    }

    // The server's sign-in challenge is short-lived. Refresh a request that has
    // been waiting a while when the person comes back to the tab.
    function refreshStaleAutofill() {
      if (document.visibilityState !== "visible" || busy.current) return;
      if (Date.now() - autofillStartedAt.current < AUTOFILL_REFRESH_MS) return;
      void startAutofill();
    }
    document.addEventListener("visibilitychange", refreshStaleAutofill);

    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", refreshStaleAutofill);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up once per page load by design
  }, []);

  async function onPasskeyClick() {
    setError(null);
    setNotice(null);
    setPasskeyNote(null);
    setUnverifiedEmail(null);
    setPending(true);
    busy.current = true;
    // The browser drops the waiting autofill request for this one; ignore how it ends.
    autofillRun.current++;
    try {
      const { error } = await authClient.signIn.passkey();
      if (!error) return enter();
      // "Dismissed" and "the browser wouldn't show a prompt" look the same from here, so say what happened either way.
      if (isPasskeyCancel(error)) setPasskeyNote(PASSKEY_NOT_USED);
      else showPasskeyError(error);
    } catch (thrown) {
      if (isPasskeyCancel(thrown)) setPasskeyNote(PASSKEY_NOT_USED);
      else showPasskeyError(null);
    } finally {
      busy.current = false;
      setPending(false);
    }
    void startAutofill();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    setError(null);
    setNotice(null);
    setPasskeyNote(null);
    setUnverifiedEmail(null);
    setPending(true);
    busy.current = true;
    try {
      const { data, error } = await authClient.signIn.email({ email, password });

      if (error) {
        if (error.code === "EMAIL_NOT_VERIFIED") setUnverifiedEmail(email);
        setPasswordRejected(true);
        setError(authErrorMessage(error, "Couldn't sign in."));
        return;
      }
      // The password was right but the account also needs a code from the authenticator app.
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        router.push(`/second-step?next=${encodeURIComponent(next)}`);
        return;
      }
      enter();
    } catch {
      setPasswordRejected(true);
      setError("Couldn't sign in.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function resendVerification() {
    if (!unverifiedEmail) return;
    setPending(true);
    try {
      const { error } = await authClient.sendVerificationEmail({ email: unverifiedEmail, callbackURL: next });
      if (error) {
        setError(authErrorMessage(error, "Couldn't send the verification email."));
        return;
      }
      setError(null);
      setNotice(`Verification email sent to ${unverifiedEmail}. Check your inbox.`);
    } catch {
      setError("Couldn't send the verification email.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && (
        <Alert
          tone="danger"
          action={
            unverifiedEmail ? (
              <button type="button" onClick={resendVerification} disabled={pending} className="sk-btn sk-btn--secondary sk-btn--sm">
                Resend verification email
              </button>
            ) : null
          }
        >
          {error}
        </Alert>
      )}
      {passkeyNote && <Alert tone="info">{passkeyNote}</Alert>}
      {notice && (
        <Alert tone="success">
          {notice}
        </Alert>
      )}

      <div className="sk-field">
        <label htmlFor="email" className="sk-label">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username webauthn"
          required
          disabled={pending}
          className="sk-input h-11"
          placeholder="john@example.com"
        />
      </div>

      <div className="sk-field">
        <label htmlFor="password" className="sk-label">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={error && passwordRejected && !unverifiedEmail ? true : undefined}
          required
          disabled={pending}
          className="sk-input h-11"
          placeholder="Your password"
        />
      </div>

      <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
        {pending ? "Signing in..." : "Sign in"}
      </button>

      {passkeyAvailable ? (
        <button type="button" onClick={onPasskeyClick} disabled={pending} className="sk-btn sk-btn--secondary h-11 w-full">
          Sign in with a passkey
        </button>
      ) : null}
    </form>
  );
}
