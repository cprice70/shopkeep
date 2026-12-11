import type { Metadata } from "next";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import { getSession } from "@/lib/auth";
import { findPendingInvitation } from "@/lib/auth/invitations";
import { db } from "@/lib/db";
import { AcceptInvitationButton } from "./AcceptInvitationButton";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { referrer: "no-referrer" };

export default async function AcceptInvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invitation = await findPendingInvitation(db, id);

  if (!invitation) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-ink">Invitation Not Valid</h1>
        <p className="sk-muted">
          It may have expired, been canceled, or already been used. Ask the person who invited you to send a new one.
        </p>
        <Link href="/login" className="font-medium text-accent hover:text-accent-hover">
          Go to sign in
        </Link>
      </div>
    );
  }

  const here = `/accept-invitation/${invitation.id}`;
  const header = (
    <div className="space-y-1">
      <h1 className="text-xl font-semibold text-ink">Join {invitation.organizationName}</h1>
      <p className="sk-muted">
        {invitation.inviterName} invited <strong>{invitation.email}</strong> to join {invitation.organizationName} on
        ShopKeep.
      </p>
    </div>
  );

  const session = await getSession();

  if (session.status === "anonymous") {
    return (
      <div className="space-y-6">
        {header}
        <div className="space-y-3">
          <Link
            href={`/signup?email=${encodeURIComponent(invitation.email)}&next=${encodeURIComponent(here)}`}
            className="sk-btn sk-btn--primary h-11 w-full"
          >
            Create an account
          </Link>
          <Link href={`/login?next=${encodeURIComponent(here)}`} className="sk-btn sk-btn--secondary h-11 w-full">
            I already have an account
          </Link>
        </div>
      </div>
    );
  }

  if (session.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
    return (
      <div className="space-y-6">
        {header}
        <p className="sk-muted">
          You&apos;re signed in as <strong>{session.user.email}</strong>. Sign out, then open the invitation link again
          and sign in as {invitation.email}.
        </p>
        <SignOutButton className="sk-btn sk-btn--secondary h-11 w-full" />
      </div>
    );
  }

  if (session.status === "member") {
    return (
      <div className="space-y-6">
        {header}
        <p className="sk-muted">
          This account already belongs to a business. Sign out and use a different email to join{" "}
          {invitation.organizationName}.
        </p>
        <SignOutButton className="sk-btn sk-btn--secondary h-11 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <AcceptInvitationButton invitationId={invitation.id} organizationName={invitation.organizationName} />
    </div>
  );
}
