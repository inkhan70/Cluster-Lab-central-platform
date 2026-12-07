import { z } from "zod";
import { DONATION_MAX_CENTS, DONATION_MIN_CENTS, WITHDRAWAL_MAX_CENTS, WITHDRAWAL_MIN_CENTS } from "./payment-config";
export const ROLES = ["owner", "admin", "viewer"] as const;
export type Role = (typeof ROLES)[number];
// Only the owner can move money out; admins can see payments but not withdraw.
export const PERMISSIONS: Record<Role, string[]> = {
  owner: ["apps:read", "apps:write", "audit:read", "payments:read", "payments:withdraw"],
  admin: ["apps:read", "apps:write", "payments:read"],
  viewer: ["apps:read"],
};
export const can = (role: Role | undefined, perm: string) => !!role && PERMISSIONS[role]?.includes(perm);
export const appId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/);
export const appCreate = z.object({
  appId, name: z.string().min(1).max(80),
  platform: z.enum(["android", "web", "both"]),
  packageId: z.string().regex(/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/).nullable().default(null),
});
export const appPatch = z.object({
  name: z.string().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
  privacyPolicyUrl: z.string().url().nullable().optional(),
  supportEnabled: z.boolean().optional(),
  donationsEnabled: z.boolean().optional(),
}).strict();
export const donationAmount = z.object({
  amountCents: z.number().int().min(DONATION_MIN_CENTS).max(DONATION_MAX_CENTS),
}).strict();
export const withdrawalCreate = z.object({
  amountCents: z.number().int().min(WITHDRAWAL_MIN_CENTS).max(WITHDRAWAL_MAX_CENTS),
  destinationId: z.string().regex(/^ba_[A-Za-z0-9]{6,64}$/),
}).strict();
export const withdrawalAction = z.object({
  action: z.enum(["send", "cancel"]),
}).strict();

/** Tolerates "Owner", " owner " etc.; returns undefined for anything that is not a known role. */
export const normalizeRole = (v: unknown): Role | undefined => {
  const r = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (ROLES as readonly string[]).includes(r) ? (r as Role) : undefined;
};
