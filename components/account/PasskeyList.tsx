"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import toast from "react-hot-toast";
import { Alert, Button, Card, CardBody, CardHeader, ConfirmDialog, Input } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage, type AuthClientError } from "@/lib/auth/errors";
import {
  MAX_PASSKEY_NAME,
  cleanPasskeyName,
  isPasskeyCancel,
  passkeysSupported,
  suggestPasskeyName,
} from "@/lib/passkey-support";

interface PasskeyRow {
  id: string;
  name?: string | null;
  createdAt?: string | Date | null;
}

interface Problem {
  message: string;
  /** The session is too old to change passkeys; signing in again fixes it. */
  needsSignIn: boolean;
}

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const FALLBACK = "Couldn't update your passkeys. Try again.";
const NOT_ADDED = "No passkey was added. Try again when you're ready.";

function problemFrom(error: AuthClientError, fallback = FALLBACK): Problem {
  return { message: authErrorMessage(error, fallback), needsSignIn: error.code === "SESSION_NOT_FRESH" };
}

export default function PasskeyList() {
  const router = useRouter();
  const [passkeys, setPasskeys] = useState<PasskeyRow[] | null>(null);
  // null until checked in the browser, so neither the button nor the "can't" note flashes.
  const [supported, setSupported] = useState<boolean | null>(null);
  const renameButtons = useRef(new Map<string, HTMLButtonElement>());
  /** The row whose Rename button should get focus back once its name field closes. */
  const refocusRow = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // Shown when the browser's passkey prompt ends without a passkey. Not an error.
  const [note, setNote] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string; error: string | null } | null>(null);
  const [toRemove, setToRemove] = useState<PasskeyRow | null>(null);

  const load = useCallback(async (): Promise<PasskeyRow[] | null> => {
    try {
      const { data, error } = await authClient.passkey.listUserPasskeys();
      if (error || !data) {
        setProblem({ message: "Couldn't load your passkeys. Reload the page to try again.", needsSignIn: false });
        return null;
      }
      setPasskeys(data);
      return data;
    } catch {
      setProblem({ message: "Couldn't load your passkeys. Reload the page to try again.", needsSignIn: false });
      return null;
    }
  }, []);

  useEffect(() => {
    // Checked after mount: the server render can't know what the browser supports.
    setSupported(passkeysSupported());
    void load();
  }, [load]);

  function closeRename() {
    refocusRow.current = renaming?.id ?? null;
    setRenaming(null);
  }

  // Closing the name field removes the focused element; put focus back on the
  // row's Rename button so keyboard and screen-reader users keep their place.
  useEffect(() => {
    if (renaming || busy || !refocusRow.current) return;
    renameButtons.current.get(refocusRow.current)?.focus();
    refocusRow.current = null;
  }, [renaming, busy, passkeys]);

  /**
   * Runs one change and reports how it ended. "Dismissed" and "the browser
   * wouldn't show a prompt" look the same from here, so both get a plain note
   * that nothing was added. Returns whether it worked.
   */
  async function change(action: () => Promise<{ error: AuthClientError | null }>): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      const { error } = await action();
      if (!error) return true;
      if (isPasskeyCancel(error)) setNote(NOT_ADDED);
      else setProblem(problemFrom(error));
      return false;
    } catch (thrown) {
      if (isPasskeyCancel(thrown)) setNote(NOT_ADDED);
      else setProblem({ message: FALLBACK, needsSignIn: false });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const before = new Set((passkeys ?? []).map((p) => p.id));
    const ok = await change(() => authClient.passkey.addPasskey({ name: suggestPasskeyName(navigator.userAgent) }));
    if (!ok) return;
    toast.success("Passkey added");
    const after = await load();
    // Open the new one for renaming: the suggested name is only a guess.
    const added = after?.find((p) => !before.has(p.id));
    if (added) setRenaming({ id: added.id, value: added.name ?? "", error: null });
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming) return;
    const name = cleanPasskeyName(renaming.value);
    if (!name) {
      setRenaming({ ...renaming, error: `Enter a name up to ${MAX_PASSKEY_NAME} characters.` });
      return;
    }
    const ok = await change(() => authClient.passkey.updatePasskey({ id: renaming.id, name }));
    if (!ok) return;
    closeRename();
    await load();
  }

  function cancelRenameOnEscape(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") closeRename();
  }

  async function confirmRemove() {
    if (!toRemove) return;
    const { id } = toRemove;
    const ok = await change(() => authClient.passkey.deletePasskey({ id }));
    setToRemove(null);
    if (!ok) return;
    toast.success("Passkey removed");
    await load();
  }

  async function signInAgain() {
    setBusy(true);
    try {
      await authClient.signOut();
    } finally {
      router.push("/login?next=/dashboard/account");
      router.refresh();
    }
  }

  return (
    <>
      <Card>
        <CardHeader level={3} title="Passkeys" />
        <CardBody>
          <p className="text-sm text-ink-muted">
            Sign in with your fingerprint, face or device PIN instead of a password.
          </p>

          {problem ? (
            <Alert
              tone="danger"
              className="mt-4"
              action={
                problem.needsSignIn ? (
                  <Button variant="secondary" size="sm" disabled={busy} onClick={signInAgain}>
                    Sign in again
                  </Button>
                ) : null
              }
            >
              {problem.message}
            </Alert>
          ) : null}

          {note ? (
            <Alert tone="info" className="mt-4">
              {note}
            </Alert>
          ) : null}

          {passkeys && passkeys.length === 0 ? (
            <p className="mt-4 text-sm">You haven&apos;t added a passkey yet.</p>
          ) : null}

          {passkeys && passkeys.length > 0 ? (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {passkeys.map((passkey) => {
                const name = passkey.name?.trim() || "Passkey";
                const editing = renaming?.id === passkey.id ? renaming : null;
                return (
                  <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                    {editing ? (
                      <form onSubmit={saveName} className="flex flex-[1_1_260px] flex-wrap items-start gap-2">
                        <div className="flex-[1_1_180px]">
                          <Input
                            aria-label="Passkey name"
                            aria-invalid={editing.error ? true : undefined}
                            aria-describedby={editing.error ? `passkey-name-error-${passkey.id}` : undefined}
                            value={editing.value}
                            maxLength={MAX_PASSKEY_NAME}
                            autoFocus
                            onFocus={(event) => event.currentTarget.select()}
                            onChange={(event) => setRenaming({ ...editing, value: event.target.value, error: null })}
                            onKeyDown={cancelRenameOnEscape}
                          />
                          {editing.error ? (
                            <p id={`passkey-name-error-${passkey.id}`} className="mt-1 text-sm text-danger">
                              {editing.error}
                            </p>
                          ) : null}
                        </div>
                        <Button type="submit" size="sm" disabled={busy}>
                          Save
                        </Button>
                        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={closeRename}>
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <>
                        <div className="min-w-0 flex-[1_1_200px]">
                          <div className="truncate font-medium">{name}</div>
                          {passkey.createdAt ? (
                            <div className="text-sm text-ink-muted">Added {dateFormat.format(new Date(passkey.createdAt))}</div>
                          ) : null}
                        </div>
                        <div className="flex gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            aria-label={`Rename ${name}`}
                            ref={(node) => {
                              if (node) renameButtons.current.set(passkey.id, node);
                              else renameButtons.current.delete(passkey.id);
                            }}
                            onClick={() => setRenaming({ id: passkey.id, value: name, error: null })}
                          >
                            Rename
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`Remove ${name}`}
                            onClick={() => setToRemove(passkey)}
                          >
                            Remove
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}

          <div className="mt-4">
            {supported === null ? null : supported ? (
              <Button disabled={busy || passkeys === null} onClick={add}>
                Add a passkey
              </Button>
            ) : (
              <p className="text-sm text-ink-muted">
                This browser can&apos;t create passkeys. Try a current version of Chrome, Safari, Edge or Firefox.
              </p>
            )}
          </div>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={toRemove !== null}
        destructive
        busy={busy}
        title="Remove this passkey?"
        body="You won't be able to sign in with it. Your password still works."
        confirmLabel="Remove passkey"
        cancelLabel="Keep passkey"
        onConfirm={confirmRemove}
        onCancel={() => setToRemove(null)}
      />
    </>
  );
}
