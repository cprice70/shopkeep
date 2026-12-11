import AuthenticatorSettings from "@/components/account/AuthenticatorSettings";
import PasskeyList from "@/components/account/PasskeyList";
import { PageHeader } from "@/components/ui";
import { requireActiveMember } from "@/lib/auth";
import { ownerSecondStepRequired } from "@/lib/auth/second-step";

export const dynamic = "force-dynamic";

/** About the signed-in person, so every member reaches it. Settings is about the business and stays owner-only. */
export default async function AccountPage() {
  const user = await requireActiveMember();
  // An owner can't turn it off while owners are required to have it; the server refuses too.
  const canTurnOff = !(user.role === "owner" && ownerSecondStepRequired());

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <PageHeader title="Account" subtitle="How you sign in to ShopKeep." />

      <h2 className="mt-2 text-xl font-semibold">Security</h2>
      <PasskeyList />
      <AuthenticatorSettings on={user.secondStepOn} canTurnOff={canTurnOff} />
    </div>
  );
}
