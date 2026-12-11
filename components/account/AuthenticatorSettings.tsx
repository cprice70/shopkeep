"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";
import AuthenticatorSetup from "./AuthenticatorSetup";
import BackupCodes from "./BackupCodes";

type Prompt = "new-codes" | "turn-off";

/**
 * The authenticator app for the signed-in person. `on` comes from the server
 * and is re-read after every change; `canTurnOff` is false for an owner while
 * owners are required to have it.
 */
export default function AuthenticatorSettings({ on, canTurnOff }: { on: boolean; canTurnOff: boolean }) {
  const router = useRouter();
  const [settingUp, setSettingUp] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  function openPrompt(next: Prompt) {
    setPrompt(next);
    setPassword("");
    setError(null);
  }

  function closePrompt() {
    setPrompt(null);
    setPassword("");
    setError(null);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt) return;
    setError(null);
    setPending(true);
    try {
      if (prompt === "new-codes") {
        const { data, error: problem } = await authClient.twoFactor.generateBackupCodes({ password });
        if (problem || !data) return setError(authErrorMessage(problem, "Couldn't make new codes. Try again."));
        setNewCodes(data.backupCodes);
        closePrompt();
      } else {
        const { error: problem } = await authClient.twoFactor.disable({ password });
        if (problem) return setError(authErrorMessage(problem, "Couldn't turn it off. Try again."));
        setNewCodes(null);
        closePrompt();
        toast.success("Authenticator app turned off");
        router.refresh();
      }
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader level={3} title="Authenticator app" action={<Badge>{on ? "On" : "Off"}</Badge>} />
      <CardBody>
        <p className="text-sm text-ink-muted">Asks for a 6-digit code when you sign in with your password.</p>

        {!on && !settingUp ? (
          <div className="mt-4">
            <Button onClick={() => setSettingUp(true)}>Turn on</Button>
          </div>
        ) : null}

        {settingUp ? (
          <div className="mt-4">
            <AuthenticatorSetup
              onDone={() => {
                setSettingUp(false);
                router.refresh();
              }}
            />
          </div>
        ) : null}

        {on && !settingUp ? (
          <div className="mt-4 space-y-4">
            {newCodes ? <BackupCodes codes={newCodes} replaced /> : null}

            {prompt ? (
              <form onSubmit={confirm} className="space-y-3" noValidate>
                <p className="text-sm">
                  {prompt === "new-codes"
                    ? "Enter your password to replace your backup codes."
                    : "Enter your password to turn the authenticator app off."}
                </p>
                {error && <Alert tone="danger">{error}</Alert>}
                <div className="max-w-xs">
                  <Input
                    type="password"
                    aria-label="Your password"
                    autoComplete="current-password"
                    autoFocus
                    required
                    disabled={pending}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" variant={prompt === "turn-off" ? "danger" : "primary"} disabled={pending || password === ""}>
                    {pending ? "Checking..." : "Confirm"}
                  </Button>
                  <Button type="button" variant="ghost" disabled={pending} onClick={closePrompt}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => openPrompt("new-codes")}>
                  Show new codes
                </Button>
                {canTurnOff ? (
                  <Button variant="ghost" size="sm" onClick={() => openPrompt("turn-off")}>
                    Turn off
                  </Button>
                ) : (
                  <span className="text-sm text-ink-muted">Owners must keep this on.</span>
                )}
              </div>
            )}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
