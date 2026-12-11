"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage, type AuthClientError } from "@/lib/auth/errors";
import { cleanCode, isAuthenticatorCode } from "@/lib/second-step-code";

const FALLBACK = "Couldn't check that code. Try again.";

/** The second step of a password sign-in: a code from the authenticator app, or a backup code. */
export function SecondStepForm({ next }: { next: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"app" | "backup">("app");
  const [value, setValue] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  function fail(problem: AuthClientError | null) {
    // The password step lapsed (about ten minutes) or never happened; no code can work now.
    if (problem?.code === "INVALID_TWO_FACTOR_COOKIE") {
      router.replace(`/login?again=1&next=${encodeURIComponent(next)}`);
      return;
    }
    setError(authErrorMessage(problem, FALLBACK));
    setValue("");
  }

  // Put the cursor back for the next try. Done once the field is enabled again:
  // a browser won't focus it while it is disabled for the request.
  useEffect(() => {
    if (error && !pending) field.current?.focus();
  }, [error, pending]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (mode === "app" && !isAuthenticatorCode(value)) {
      setFieldError("Enter the 6-digit code.");
      return;
    }
    if (mode === "backup" && value.trim() === "") {
      setFieldError("Enter one of your backup codes.");
      return;
    }
    setFieldError(null);

    setPending(true);
    try {
      const { error: problem } =
        mode === "app"
          ? await authClient.twoFactor.verifyTotp({ code: cleanCode(value), trustDevice })
          : await authClient.twoFactor.verifyBackupCode({ code: value.trim(), trustDevice });
      if (problem) return fail(problem);
      router.push(next);
      router.refresh();
    } catch {
      fail(null);
    } finally {
      setPending(false);
    }
  }

  function switchMode() {
    setMode(mode === "app" ? "backup" : "app");
    setValue("");
    setFieldError(null);
    setError(null);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <p className="sk-muted">
        {mode === "app" ? "Enter the 6-digit code from your authenticator app" : "Enter one of your backup codes"}
      </p>

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="sk-field">
        <label htmlFor="second-step-code" className="sk-label">
          {mode === "app" ? "6-digit code" : "Backup code"}
        </label>
        <input
          ref={field}
          id="second-step-code"
          name="code"
          // Remounts on switch so the right keyboard and autofill hints apply.
          key={mode}
          type="text"
          inputMode={mode === "app" ? "numeric" : "text"}
          autoComplete={mode === "app" ? "one-time-code" : "off"}
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
          required
          disabled={pending}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setFieldError(null);
          }}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "second-step-code-error" : undefined}
          className="sk-input h-11"
        />
        {fieldError && (
          <p id="second-step-code-error" className="mt-1 text-sm text-danger">
            {fieldError}
          </p>
        )}
      </div>

      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={trustDevice}
          disabled={pending}
          onChange={(event) => setTrustDevice(event.target.checked)}
        />
        Trust this device for 30 days
      </label>

      <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
        {pending ? "Checking..." : "Continue"}
      </button>

      <button type="button" onClick={switchMode} disabled={pending} className="sk-btn sk-btn--ghost h-11 w-full">
        {mode === "app" ? "Use a backup code instead" : "Use your authenticator app instead"}
      </button>
    </form>
  );
}
