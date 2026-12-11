"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";

export function SignupForm({ next, invitedEmail }: { next: string; invitedEmail?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    setError(null);
    if (password !== String(form.get("confirmPassword"))) {
      setError("Passwords do not match");
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.signUp.email({ name, email, password, callbackURL: next });

      if (error) {
        setError(authErrorMessage(error, "Couldn't create your account."));
        return;
      }
      setSentTo(email);
    } catch {
      setError("Couldn't create your account.");
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-ink">Check your inbox</h1>
        <p className="sk-muted">
          We sent a verification link to <strong>{sentTo}</strong>. Open it to finish setting up your account.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">Create Account</h1>
        <p className="sk-muted">Join ShopKeep to manage your shop</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        {error && (
          <Alert tone="danger">
            {error}
          </Alert>
        )}

        <div className="sk-field">
          <label htmlFor="name" className="sk-label">
            Full Name
          </label>
          <input
            id="name"
            name="name"
            type="text"
            autoComplete="name"
            required
            minLength={2}
            disabled={pending}
            className="sk-input h-11"
            placeholder="John Doe"
          />
        </div>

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
            defaultValue={invitedEmail}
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
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            disabled={pending}
            className="sk-input h-11"
            placeholder="At least 12 characters"
          />
        </div>

        <div className="sk-field">
          <label htmlFor="confirmPassword" className="sk-label">
            Confirm Password
          </label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            maxLength={128}
            disabled={pending}
            className="sk-input h-11"
            placeholder="Confirm your password"
          />
        </div>

        <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
          {pending ? "Creating account..." : "Create Account"}
        </button>
      </form>
    </div>
  );
}
