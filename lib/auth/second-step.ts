/** Error code for requests from an owner who hasn't set the authenticator app up yet. */
export const SECOND_STEP_REQUIRED = "SECOND_STEP_REQUIRED";

/** Error code when an owner tries to turn the authenticator app off while owners must have it. */
export const OWNER_CANNOT_TURN_OFF = "OWNER_SECOND_STEP_REQUIRED";

/**
 * Whether owners must have the authenticator app on before they can use the
 * app. Off unless REQUIRE_OWNER_SECOND_STEP is exactly "true", so it can ship
 * dark and be turned on once the operator has enrolled and tried the reset script.
 */
export function ownerSecondStepRequired(env: Record<string, string | undefined> = process.env): boolean {
  return env.REQUIRE_OWNER_SECOND_STEP === "true";
}
