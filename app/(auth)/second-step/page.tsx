import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth/redirects";
import { hasPendingSecondStep } from "@/lib/second-step-code";
import { SecondStepForm } from "./SecondStepForm";

export const dynamic = "force-dynamic";

export default async function SecondStepPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const next = safeNext((await searchParams).next);

  // Reached from a bookmark, the back button, or after the password step lapsed:
  // a code can't work, so start again instead of showing a form that only fails.
  const cookieNames = (await cookies()).getAll().map((cookie) => cookie.name);
  if (!hasPendingSecondStep(cookieNames)) {
    redirect(`/login?again=1&next=${encodeURIComponent(next)}`);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">One more step</h1>
      </div>

      <SecondStepForm next={next} />

      <p className="text-center text-sm text-ink-muted">
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:text-accent-hover">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
