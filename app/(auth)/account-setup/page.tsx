import { requireSetupSession } from "@/lib/auth";
import { safeNext } from "@/lib/auth/redirects";
import { AccountSetup } from "./AccountSetup";

export const dynamic = "force-dynamic";

export default async function AccountSetupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The one page a blocked owner may open; anyone with nothing to set up is sent on.
  await requireSetupSession();
  const next = safeNext((await searchParams).next);

  return <AccountSetup next={next} />;
}
