import Link from "next/link";
import { redirect } from "next/navigation";
import SignOutButton from "@/components/SignOutButton";
import { requireSession } from "@/lib/auth";
import { findPendingInvitationsForEmail } from "@/lib/auth/invitations";
import { db } from "@/lib/db";
import { CreateOrganizationForm } from "./CreateOrganizationForm";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const session = await requireSession();
  if (session.status === "member") redirect("/dashboard");

  const invitations = await findPendingInvitationsForEmail(db, session.user.email);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">Name Your Business</h1>
        <p className="sk-muted">
          Products, orders and integrations belong to your business. You can invite staff from Settings next.
        </p>
      </div>
      {invitations.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-ink">You&apos;ve been invited</h2>
          <div className="space-y-2">
            {invitations.map((invitation) => (
              <Link key={invitation.id} href={`/accept-invitation/${invitation.id}`} className="sk-btn sk-btn--primary h-11 w-full">
                Join {invitation.organizationName}
              </Link>
            ))}
          </div>
          <p className="text-center text-sm text-ink-muted">Or start your own business:</p>
        </div>
      )}
      <CreateOrganizationForm />
      <p className="text-center text-sm text-ink-muted">
        Wrong account?{" "}
        <SignOutButton className="font-medium text-accent hover:text-accent-hover" />
      </p>
    </div>
  );
}
