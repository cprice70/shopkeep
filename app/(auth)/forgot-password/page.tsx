"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setError(null);
    setPending(true);
    try {
      const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      // The server returns success whether or not the account exists, so surfacing
      // the real error here doesn't enable email enumeration.
      if (error?.status === 429) {
        setError("Too many attempts, try again shortly");
        return;
      }
      if (error) {
        setError(authErrorMessage(error, "Couldn't send the reset link."));
        return;
      }
      setSent(true);
    } catch {
      setError("Couldn't send the reset link.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">Reset Password</h1>
        <p className="sk-muted">We&apos;ll email you a link to choose a new password</p>
      </div>

      {sent ? (
        <Alert tone="success">
          If an account exists for that email, we sent a password reset link.
        </Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error && (
            <Alert tone="danger">
              {error}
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
              autoComplete="email"
              required
              disabled={pending}
              className="sk-input h-11"
              placeholder="john@example.com"
            />
          </div>
          <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
            {pending ? "Sending..." : "Send reset link"}
          </button>
        </form>
      )}

      <p className="text-center text-sm">
        <Link href="/login" className="font-medium text-accent hover:text-accent-hover">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
