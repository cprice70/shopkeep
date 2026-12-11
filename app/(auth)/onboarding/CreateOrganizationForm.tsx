"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";
import { organizationSlug } from "@/lib/organization-slug";

export function CreateOrganizationForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("businessName")).trim();

    setError(null);
    setPending(true);
    try {
      const { error } = await authClient.organization.create({
        name,
        slug: organizationSlug(name, crypto.randomUUID().slice(0, 6)),
      });

      if (error) {
        setError(authErrorMessage(error, "Couldn't create your business."));
        setPending(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Couldn't create your business.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && (
        <Alert tone="danger">
          {error}
        </Alert>
      )}
      <div className="sk-field">
        <label htmlFor="businessName" className="sk-label">
          Business Name
        </label>
        <input id="businessName" name="businessName" type="text" required minLength={2} disabled={pending} className="sk-input h-11" placeholder="My Shop" />
      </div>
      <button type="submit" disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
        {pending ? "Creating..." : "Continue"}
      </button>
    </form>
  );
}
