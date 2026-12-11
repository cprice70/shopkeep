"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, Field, Input, Table, Td, Th } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { authErrorMessage } from "@/lib/auth/errors";

type FullOrganization = typeof authClient.$Infer.ActiveOrganization;

const ROLE_LABELS: Record<string, string> = { owner: "Owner", admin: "Admin", staff: "Staff", member: "Member" };
const roleLabel = (role: string) => ROLE_LABELS[role] ?? "Member";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export default function TeamManagement({ organizationId }: { organizationId: string }) {
  const [organization, setOrganization] = useState<FullOrganization | null>(null);
  const [inviting, setInviting] = useState(false);
  const [toRemove, setToRemove] = useState<{ id: string; email: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    const fallback = "Couldn't load your team";
    try {
      const { data, error } = await authClient.organization.getFullOrganization({ query: { organizationId } });
      if (error) {
        toast.error(authErrorMessage(error, fallback));
        return;
      }
      setOrganization(data);
    } catch {
      toast.error(fallback);
    }
  }, [organizationId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("inviteEmail")).trim();
    const fallback = "Couldn't send the invitation";
    setInviting(true);
    try {
      const { error } = await authClient.organization.inviteMember({ email, role: "staff", organizationId });
      if (error) {
        toast.error(authErrorMessage(error, fallback));
        return;
      }
      toast.success(`Invitation sent to ${email}`);
      formRef.current?.reset();
    } catch {
      toast.error(fallback);
      return;
    } finally {
      setInviting(false);
    }
    await load();
  }

  async function copyLink(invitationId: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/accept-invitation/${invitationId}`);
      toast.success("Invitation link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  }

  async function cancel(invitationId: string) {
    const fallback = "Couldn't cancel the invitation";
    try {
      const { error } = await authClient.organization.cancelInvitation({ invitationId });
      if (error) {
        toast.error(authErrorMessage(error, fallback));
        return;
      }
    } catch {
      toast.error(fallback);
      return;
    }
    await load();
  }

  async function confirmRemove() {
    if (!toRemove) return;
    const memberId = toRemove.id;
    const fallback = "Couldn't remove the member";
    try {
      const { error } = await authClient.organization.removeMember({ memberIdOrEmail: memberId, organizationId });
      setToRemove(null);
      if (error) {
        toast.error(authErrorMessage(error, fallback));
        return;
      }
    } catch {
      setToRemove(null);
      toast.error(fallback);
      return;
    }
    await load();
  }

  const pending = (organization?.invitations ?? []).filter((i) => i.status === "pending");
  const members = organization?.members ?? [];
  const now = new Date();

  return (
    <>
      <Card>
        <CardHeader level={3} title="Invite a teammate" />
        <CardBody>
          <form ref={formRef} onSubmit={invite} className="flex flex-wrap items-end gap-3">
            <Field
              label="Email"
              htmlFor="invite-email"
              className="flex-[1_1_280px]"
              hint="They get an email with a link to create their account and join as staff."
            >
              <Input
                type="email"
                id="invite-email"
                name="inviteEmail"
                required
                placeholder="name@example.com"
                aria-describedby="invite-email-hint"
              />
            </Field>
            <Button type="submit" disabled={inviting} className="mb-5">
              {inviting ? "Sending..." : "Send invitation"}
            </Button>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader level={3} title="People" />
        <Table>
          <thead>
            <tr>
              <Th>Person</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <Td>
                  {member.user.name}
                  <span className="sk-table__sub" style={{ fontFamily: "inherit" }}>
                    {member.user.email}
                  </span>
                </Td>
                <Td>
                  <Badge>{roleLabel(member.role)}</Badge>
                </Td>
                <Td>Joined</Td>
                <Td>
                  {member.role === "staff" ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${member.user.email}`}
                        onClick={() => setToRemove({ id: member.id, email: member.user.email })}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : null}
                </Td>
              </tr>
            ))}
            {pending.map((invitation) => {
              const expiresAt = new Date(invitation.expiresAt);
              const expired = expiresAt <= now;
              return (
                <tr key={invitation.id}>
                  <Td>{invitation.email}</Td>
                  <Td>
                    <Badge>Staff</Badge>
                  </Td>
                  <Td>
                    <Badge tone={expired ? "neutral" : "warning"}>
                      {expired ? "Invitation expired" : "Invited, expires"} {dateFormat.format(expiresAt)}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      {!expired ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label={`Copy link for ${invitation.email}`}
                          onClick={() => copyLink(invitation.id)}
                        >
                          Copy link
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Cancel invitation for ${invitation.email}`}
                        onClick={() => cancel(invitation.id)}
                      >
                        Cancel invitation
                      </Button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <ConfirmDialog
        open={toRemove !== null}
        destructive
        title={`Remove ${toRemove?.email ?? "this person"}?`}
        body="They lose access to this shop right away. You can invite them again later."
        confirmLabel="Remove member"
        cancelLabel="Keep member"
        onConfirm={confirmRemove}
        onCancel={() => setToRemove(null)}
      />
    </>
  );
}
