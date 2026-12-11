import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { requireActiveMember } from "@/lib/auth";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await requireActiveMember();
  if (user.role !== "owner") redirect("/dashboard");
  return <>{children}</>;
}
