import { ShieldCheck, UserCog } from "lucide-react";

import { Badge } from "@proteus/ui";
import { roleBadgeTone, type RoleBadgeTone } from "@/lib/role-badge";
import { cn } from "@/lib/utils";

/**
 * Role badges for the Members admin UI. Theme tokens only (primary /
 * information tints, secondary, muted) so every preset and dark mode stay
 * consistent; text stays on `foreground` for readable contrast at `text-xs`.
 * Presentation only — the tone never drives any access decision.
 */
const TONE_CLASSES: Record<RoleBadgeTone, string> = {
  protected: "border-primary/40 bg-primary/10 text-foreground",
  elevated: "border-information/40 bg-information/10 text-foreground",
  standard: "",
};

export function RoleBadge({ role }: { role: { key?: string; name: string; protected: boolean } }) {
  const tone = roleBadgeTone(role);
  return (
    <Badge
      data-tone={tone}
      variant={tone === "standard" ? "secondary" : "outline"}
      className={cn("max-w-full", TONE_CLASSES[tone])}
    >
      {tone === "protected" ? <ShieldCheck data-icon="inline-start" aria-hidden="true" className="text-primary" /> : null}
      {tone === "elevated" ? <UserCog data-icon="inline-start" aria-hidden="true" className="text-information" /> : null}
      <span className="truncate">{role.name}</span>
    </Badge>
  );
}

export function NoRoleBadge({ label }: { label: string }) {
  return (
    <Badge data-tone="none" variant="outline" className="border-dashed text-muted-foreground">
      {label}
    </Badge>
  );
}

export function RoleBadgeList({
  roles,
  emptyLabel,
}: {
  roles: ReadonlyArray<{ id: string; key?: string; name: string; protected: boolean }>;
  emptyLabel: string;
}) {
  if (roles.length === 0) return <NoRoleBadge label={emptyLabel} />;
  return (
    <div className="flex flex-wrap gap-1.5">
      {roles.map((role) => (
        <RoleBadge key={role.id} role={role} />
      ))}
    </div>
  );
}
