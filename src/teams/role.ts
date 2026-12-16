export type MembershipRole = "owner" | "member";

export function membershipRole(role: string): MembershipRole {
  if (role === "owner" || role === "member") {
    return role;
  }
  throw new Error(`Unknown membership role: ${role}`);
}
