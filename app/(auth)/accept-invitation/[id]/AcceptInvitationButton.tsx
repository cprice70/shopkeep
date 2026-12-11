"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";

export function AcceptInvitationButton({ invitationId, organizationName }: { invitationId: string; organizationName: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function accept() {
    setError(null);
    setPending(true);
    try {
      const { error } = await authClient.organization.acceptInvitation({ invitationId });
      if (error) {
        setError(authErrorMessage(error, "Couldn't accept the invitation."));
        setPending(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Couldn't accept the invitation.");
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <Alert tone="danger">
          {error}
        </Alert>
      )}
      <button type="button" onClick={accept} disabled={pending} className="sk-btn sk-btn--primary h-11 w-full">
        {pending ? "Joining..." : `Join ${organizationName}`}
      </button>
    </div>
  );
}
