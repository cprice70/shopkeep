import type { ReactNode } from "react";
import { SecondStepBanner } from "@/components/dashboard/SecondStepBanner";
import { Nav } from "@/components/ui";
import { requireActiveMember } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireActiveMember();

  return (
    <div className="min-h-screen bg-bg">
      <Nav email={user.email} isOwner={user.role === "owner"} />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <SecondStepBanner role={user.role} secondStepOn={user.secondStepOn} />
        {children}
      </main>
    </div>
  );
}
