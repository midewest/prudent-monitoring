import { z } from "zod";

export const LOGIN_PATH = "/login";
export const SESSION_ENDED_PATH = "/login?ended=1";
export const NO_ACCESS_PATH = "/no-access";

/** Where each role lands after signing in, and the only area it may open. */
export const HOME_PATH = {
  prudent: "/prudent",
  investor: "/investor",
  investee: "/investee",
} as const;

export type Role = keyof typeof HOME_PATH;

export type Viewer = {
  id: string;
  role: Role;
  name: string;
  /** Null for Prudent staff, who are not tied to one organisation. */
  organization: { id: string; name: string } | null;
};

const base = { id: z.string(), full_name: z.string().nullable() };
const memberOf = <T extends "investor" | "investee">(role: T) =>
  z.object({
    ...base,
    role: z.literal(role),
    organization: z.object({ id: z.string(), name: z.string(), type: z.literal(role) }),
  });

const profileSchema = z.discriminatedUnion("role", [
  z.object({ ...base, role: z.literal("prudent") }),
  memberOf("investor"),
  memberOf("investee"),
]);

/**
 * Turns a profile row into a viewer, or null if the account is not usable: no profile, an unknown
 * role, or an investor/investee without an organisation of the matching type.
 */
export function toViewer(row: unknown): Viewer | null {
  const parsed = profileSchema.safeParse(row);
  if (!parsed.success) return null;
  const profile = parsed.data;
  const organization =
    profile.role === "prudent"
      ? null
      : { id: profile.organization.id, name: profile.organization.name };
  return {
    id: profile.id,
    role: profile.role,
    name: profile.full_name?.trim() || organization?.name || "Prudent",
    organization,
  };
}
