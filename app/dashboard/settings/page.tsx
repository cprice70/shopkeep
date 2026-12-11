import { redirect } from "next/navigation";
import ShopifyIntegration from "@/components/ShopifyIntegration";
import SyncServiceIntegration from "@/components/SyncServiceIntegration";
import TeamManagement from "@/components/TeamManagement";
import { Alert, PageHeader } from "@/components/ui";
import { requireActiveMember } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireActiveMember();
  if (user.role !== "owner") redirect("/dashboard");

  return (
    <div className="mx-auto flex max-w-[880px] flex-col gap-6">
      <PageHeader title="Settings" subtitle="Your team and the stores ShopKeep reads from." />

      <h2 className="mt-2 text-xl font-semibold">Team</h2>
      <TeamManagement organizationId={user.organizationId} />

      <h2 className="mt-2 text-xl font-semibold">Connected stores</h2>
      <ShopifyIntegration />
      <SyncServiceIntegration />

      <Alert tone="info">
        Only owners can see this page and change connected stores. Staff can view and manage inventory, products and
        orders. If an invitation email doesn&apos;t arrive, use Copy link next to the invitation and send it yourself.
      </Alert>
    </div>
  );
}
