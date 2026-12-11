"use client";

import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Input } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";
import { cleanCode, isAuthenticatorCode } from "@/lib/second-step-code";
import { secretFromTotpUri } from "@/lib/totp-uri";
import BackupCodes from "./BackupCodes";

type Step =
  | { name: "password" }
  | { name: "scan"; totpURI: string; backupCodes: string[] }
  | { name: "codes"; backupCodes: string[] };

/**
 * Turns the authenticator app on: password, then scan and prove it works with
 * one code, then the backup codes. It isn't on until that code is accepted, so
 * leaving partway changes nothing. Used on the Account page and owner setup.
 */
export default function AuthenticatorSetup({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>({ name: "password" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  const totpURI = step.name === "scan" ? step.totpURI : null;

  // Drawn here in the browser: the setup key must not be sent anywhere to be turned into a picture.
  useEffect(() => {
    if (!totpURI) return;
    let current = true;
    QRCode.toString(totpURI, { type: "svg", margin: 1 })
      .then((svg) => {
        if (current) setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        // The key is also shown as text, so setup can go on without the picture.
        if (current) setQr(null);
      });
    return () => {
      current = false;
    };
  }, [totpURI]);

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { data, error: problem } = await authClient.twoFactor.enable({ password });
      // Only the authenticator-app method is configured; the other shape is for emailed codes.
      if (problem || !data || !("totpURI" in data)) {
        setError(authErrorMessage(problem, "Couldn't start setup. Try again."));
        return;
      }
      setPassword("");
      setStep({ name: "scan", totpURI: data.totpURI, backupCodes: data.backupCodes });
    } catch {
      setError("Couldn't start setup. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step.name !== "scan") return;
    setError(null);
    if (!isAuthenticatorCode(code)) {
      setFieldError("Enter the 6-digit code.");
      return;
    }
    setFieldError(null);
    setPending(true);
    try {
      const { error: problem } = await authClient.twoFactor.verifyTotp({ code: cleanCode(code) });
      if (problem) {
        setError(authErrorMessage(problem, "Couldn't check that code. Try again."));
        setCode("");
        return;
      }
      setStep({ name: "codes", backupCodes: step.backupCodes });
    } catch {
      setError("Couldn't check that code. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (step.name === "password") {
    return (
      <form onSubmit={submitPassword} className="space-y-3" noValidate>
        <p className="text-sm">Enter your password to continue.</p>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="max-w-xs">
          <Input
            type="password"
            aria-label="Your password"
            autoComplete="current-password"
            required
            disabled={pending}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending || password === ""}>
          {pending ? "Checking..." : "Continue"}
        </Button>
      </form>
    );
  }

  if (step.name === "scan") {
    const key = secretFromTotpUri(step.totpURI);
    return (
      <form onSubmit={submitCode} className="space-y-3" noValidate>
        <p className="text-sm">
          Scan this with an authenticator app such as Google Authenticator, 1Password or Authy. Can&apos;t scan? Type
          the key in instead.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {/* White behind it so the code scans in dark mode too. */}
          <div className="h-44 w-44 max-w-full shrink-0 rounded-md bg-white p-2">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- a data URL made in the page; nothing to optimise
              <img src={qr} alt="QR code to scan with your authenticator app" className="h-full w-full" />
            ) : null}
          </div>
          {key ? <code className="font-mono text-sm">{key}</code> : null}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="max-w-xs">
          <label htmlFor="authenticator-setup-code" className="sk-label">
            6-digit code
          </label>
          <Input
            id="authenticator-setup-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            disabled={pending}
            value={code}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "authenticator-setup-code-error" : undefined}
            onChange={(event) => {
              setCode(event.target.value);
              setFieldError(null);
            }}
          />
          {fieldError ? (
            <p id="authenticator-setup-code-error" className="mt-1 text-sm text-danger">
              {fieldError}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Checking..." : "Turn on"}
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      <Alert tone="success">The authenticator app is on.</Alert>
      <BackupCodes codes={step.backupCodes} />
      <Button onClick={onDone}>Done</Button>
    </div>
  );
}
