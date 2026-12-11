import { NextResponse } from "next/server";
import { SECOND_STEP_REQUIRED } from "./second-step";

/** Thrown by requireAuth when there is no signed-in organization member. */
export class UnauthorizedError extends Error {
  constructor(message = "Unauthorized: Authentication required") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/** Thrown by requireOwner when the member's role isn't allowed to do this. */
export class ForbiddenError extends Error {
  constructor(message = "Forbidden: Owner access required") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Thrown when an owner must turn the authenticator app on before doing anything else. */
export class SecondStepRequiredError extends Error {
  constructor(message = "Second step required: set up the authenticator app") {
    super(message);
    this.name = "SecondStepRequiredError";
  }
}

/**
 * The 401/403 response for an error thrown by an auth guard, or null for any
 * other error. Matches on the error's class, never its message, so an unrelated
 * failure that happens to mention "Forbidden" still surfaces as a 500.
 */
export function authErrorResponse(error: unknown): NextResponse | null {
  if (error instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (error instanceof SecondStepRequiredError) {
    return NextResponse.json(
      { error: "Set up your authenticator app to continue.", code: SECOND_STEP_REQUIRED },
      { status: 403 }
    );
  }
  if (error instanceof ForbiddenError) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}
