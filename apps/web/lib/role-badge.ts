/**
 * Visual tone for a tenant role badge — presentation only, never an
 * authorization input. Pure and import-free so it can be behavior-tested.
 *
 * - "protected": OWNER, or any system / grants-all role (`protected` comes
 *   from `listMemberRoles`, i.e. the same `roleIsAssignable` rule the
 *   server enforces).
 * - "elevated": Foundation's default ADMIN role (ADR-029, key `admin`).
 * - "standard": MEMBER and every other ordinary role, including any
 *   Product-defined role — Products never need a tone of their own.
 */
export type RoleBadgeTone = "protected" | "elevated" | "standard";

export function roleBadgeTone(role: { key?: string; protected: boolean }): RoleBadgeTone {
  if (role.protected) return "protected";
  if (role.key === "admin") return "elevated";
  return "standard";
}

/** Up to two uppercase initials from a display name, falling back to the email. */
export function memberInitials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 0) {
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
    return (first + last).toUpperCase();
  }
  return email.slice(0, 2).toUpperCase();
}
