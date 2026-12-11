/**
 * Authentication types for ShopKeep
 */

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "owner" | "staff";
  organizationId: string;
  /** Whether password sign-in asks this person for an authenticator-app code. */
  secondStepOn: boolean;
}
