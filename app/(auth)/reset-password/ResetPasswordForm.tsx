"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [invalidToken, setInvalidToken] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("password"));

    setError(null);
    setInvalidToken(false);
    if (newPassword !== String(form.get("confirmPassword"))) {
      setError("Passwords do not match");
      return;
    }

    setPending(true);
    try {
      const { error } = await authClient.resetPassword({ newPassword, token });

      if (error) {
        if (error.code === "INVALID_TOKEN") setInvalidToken(true);
        setError(authErrorMessage(error, "This reset link is invalid or has expired."));
        return;
      }
      router.push("/login?reset=1");
    } catch {
      setError("This reset link is invalid or has expired.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && (
        <Alert tone="danger">
          {error}
          {invalidToken && (
            <>
              {" "}
              <Link href="/forgot-password" className="font-medium text-accent hover:text-accent-hover">
                Request a new one
              </Link>
            </>
          )}
        </Alert>
      )}
      <div className="sk-field">
        <label htmlFor="password" className="sk-label">
          New Password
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
          Confirm New Password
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
        />
      </div>
      <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
        {pending ? "Saving..." : "Set new password"}
      </button>
    </form>
  );
}
