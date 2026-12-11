import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { referrer: "no-referrer" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Better Auth redirects here with ?token=... or, for a bad or expired link, ?error=INVALID_TOKEN.
  const token = typeof params.token === "string" && !params.error ? params.token : null;

  return (
    <div className="space-y-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-ink">Choose a New Password</h1>
      </div>

      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Alert tone="danger">
          This reset link is invalid or has expired.{" "}
          <Link href="/forgot-password" className="font-medium text-accent hover:text-accent-hover">
            Request a new one
          </Link>
          .
        </Alert>
      )}
    </div>
  );
}
