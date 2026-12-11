import Link from "next/link";
import { Alert } from "@/components/ui";
import { safeNext } from "@/lib/auth/redirects";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">Sign in</h1>
        <p className="sk-muted">See what to ship, pull and print today.</p>
      </div>

      {params.reset === "1" && (
        <Alert tone="success">
          Password updated. Sign in with your new password.
        </Alert>
      )}

      {params.again === "1" && <Alert tone="info">Sign in with your password again to continue.</Alert>}

      <LoginForm next={next} />

      <div className="text-center space-y-2 text-sm text-ink-muted">
        <p>
          <Link href="/forgot-password" className="font-medium text-accent hover:text-accent-hover">
            Forgot your password?
          </Link>
        </p>
        <p>
          Don&apos;t have an account?{" "}
          <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:text-accent-hover">
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}
