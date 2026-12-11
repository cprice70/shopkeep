"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthenticatorSetup from "@/components/account/AuthenticatorSetup";
import PasskeyList from "@/components/account/PasskeyList";
import SignOutButton from "@/components/SignOutButton";
import { Alert, Button } from "@/components/ui";

/**
 * Where an owner lands when owners must have the authenticator app and theirs
 * isn't on. Nothing else in the app opens until this is done, so the only ways
 * out are finishing setup or signing out.
 */
export function AccountSetup({ next }: { next: string }) {
  const router = useRouter();
  const [done, setDone] = useState(false);

  function goOn() {
    router.push(next);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-ink">Protect your business</h1>
        <p className="sk-muted">
          Owners can connect and disconnect every store ShopKeep reads from, so owner accounts need a second step at
          sign-in. It takes about two minutes.
        </p>
      </div>

      {done ? (
        <div className="space-y-4">
          <Alert tone="success">You&apos;re protected.</Alert>
          <p className="text-sm">Add a passkey to skip the code next time (optional).</p>
          <PasskeyList />
          <Button className="h-11 w-full" onClick={goOn}>
            Continue
          </Button>
        </div>
      ) : (
        <AuthenticatorSetup onDone={() => setDone(true)} />
      )}

      <div className="text-center text-sm text-ink-muted">
        Not now? <SignOutButton className="font-medium text-accent hover:text-accent-hover" />
      </div>
    </div>
  );
}
