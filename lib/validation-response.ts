import { NextResponse } from "next/server";
import type { ZodError } from "zod";

/**
 * The 400 response for a request body that failed validation. `error` is the
 * first problem's own message because forms show `error` to the user as is;
 * `details` carries every issue.
 */
export function validationErrorResponse(error: ZodError): NextResponse {
  return NextResponse.json(
    { error: error.issues[0]?.message ?? "Invalid request body", details: error.issues },
    { status: 400 }
  );
}
