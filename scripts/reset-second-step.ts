/**
 * Lets a locked-out person back in: turns their authenticator app off and
 * removes their backup codes, passkeys, trusted devices and sessions, then
 * emails them that it happened. Their password is unchanged; an owner is asked
 * to set the authenticator app up again at their next sign-in.
 *
 * Run it only after you are satisfied who is asking. It bypasses the second
 * step on purpose.
 *
 * Needs DATABASE_URL, BETTER_AUTH_URL and the email settings, e.g.:
 *   npx tsx --env-file=.env.production.local scripts/reset-second-step.ts person@example.com
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { resetLoginUrl } from "@/lib/auth/reset-login-url";
import { resetSecondStep } from "@/lib/auth/reset-second-step";
import { db } from "@/lib/db";
import { accountResetEmail, emailTransportFromEnv } from "@/lib/email";

function describeDatabase(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const { hostname, pathname } = new URL(url);
  return `${hostname}${pathname}`;
}

async function main(): Promise<void> {
  const [email, ...extra] = process.argv.slice(2);
  if (!email || extra.length > 0) {
    throw new Error("Usage: reset-second-step.ts <email>");
  }
  // Everything the email needs is checked before anything is changed: a reset
  // that can't tell the person it happened should not start.
  const loginUrl = resetLoginUrl(process.env.BETTER_AUTH_URL);
  const transport = emailTransportFromEnv();

  console.log(`Database: ${describeDatabase()}`);
  console.log(`Account:  ${email}`);
  console.log("This turns their authenticator app off, removes their backup codes and passkeys,");
  console.log("and signs them out everywhere. They can then sign in with just their password.");

  const prompt = createInterface({ input: stdin, output: stdout });
  const typed = await prompt.question("Type the email again to confirm: ");
  prompt.close();
  if (typed.trim().toLowerCase() !== email.trim().toLowerCase()) {
    console.log("That doesn't match. Nothing was changed.");
    return;
  }

  const result = await resetSecondStep(db, email);
  if (!result.found) {
    console.log(`No account with the email ${email}. Nothing was changed.`);
    return;
  }

  const nothingToReset =
    !result.hadAuthenticator && result.passkeysRemoved === 0 && result.sessionsEnded === 0 && result.trustedDevicesCleared === 0;
  if (nothingToReset) {
    console.log(`${result.name} (${result.email}) had nothing to reset. No email sent.`);
    return;
  }

  console.log(`Reset ${result.name} (${result.email}):`);
  console.log(`  authenticator app: ${result.hadAuthenticator ? "turned off" : "was already off"}`);
  console.log(`  passkeys removed: ${result.passkeysRemoved}`);
  console.log(`  trusted devices cleared: ${result.trustedDevicesCleared}`);
  console.log(`  sessions ended: ${result.sessionsEnded}`);

  // The reset has already happened; a failed send must be reported, not hidden.
  try {
    await transport.send(
      accountResetEmail({
        to: result.email,
        name: result.name,
        loginUrl,
        at: new Date(),
      })
    );
    console.log(`Emailed ${result.email} to say this happened.`);
  } catch (error) {
    console.error(
      `The reset is done, but the email to ${result.email} was NOT sent. Tell them yourself.`,
      error instanceof Error ? error.message : String(error)
    );
    process.exitCode = 1;
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error("Reset failed:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
