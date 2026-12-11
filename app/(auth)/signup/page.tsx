import Link from "next/link";
import { safeNext } from "@/lib/auth/redirects";
import { SignupForm } from "./SignupForm";

export const dynamic = "force-dynamic";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const invitedEmail = typeof params.email === "string" ? params.email : undefined;

  return (
    <div className="space-y-6">
      <SignupForm next={next} invitedEmail={invitedEmail} />
      <p className="text-center text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:text-accent-hover">
          Sign in
        </Link>
      </p>
    </div>
  );
}
