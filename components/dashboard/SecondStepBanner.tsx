import Link from "next/link";
import { Alert } from "@/components/ui";
import type { SessionUser } from "@/types/auth";

/**
 * A nudge for owners who haven't turned the authenticator app on. Only ever
 * visible while owners aren't required to have it: once they are, such an owner
 * is sent to setup and never reaches the dashboard.
 */
export function SecondStepBanner({ role, secondStepOn }: Pick<SessionUser, "role" | "secondStepOn">) {
  if (role !== "owner" || secondStepOn) return null;

  return (
    <Alert
      tone="warning"
      className="mb-6"
      action={
        <Link href="/dashboard/account" className="sk-btn sk-btn--secondary sk-btn--sm">
          Set it up
        </Link>
      }
    >
      Protect your business: add a second step to your sign-in.
    </Alert>
  );
}
