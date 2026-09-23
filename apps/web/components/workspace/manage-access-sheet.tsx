"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";

import { assignMemberRoleAction, unassignMemberRoleAction } from "@/app/actions/tenant-members";
import { Badge, Button, FormActions, FormContainer, Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@proteus/ui";

/**
 * Manage Member Access v1 (ADR-030) — assigns/removes this member's roles
 * via `assignMemberRoleAction`/`unassignMemberRoleAction`, both of which
 * independently re-check `proteus.access.assignment.write` server-side.
 * This component only decides what to render, never the enforcement (same
 * posture as `InviteMemberSheet`/`RevokeInviteButton`).
 *
 * `currentRoles` includes any role the member already holds, including a
 * `protected` one (OWNER, system, or grants-all) — shown as a plain badge,
 * with no remove control, so this screen can never offer an OWNER
 * assignment/removal/transfer. `assignableRoles` never contains a protected
 * role to begin with (`listAssignableRoles`), so "assign" never can either.
 */
export function ManageAccessSheet({
  member,
  currentRoles,
  assignableRoles,
}: {
  member: { userId: string; name: string };
  currentRoles: ReadonlyArray<{ id: string; name: string; protected: boolean }>;
  assignableRoles: ReadonlyArray<{ id: string; name: string }>;
}) {
  const t = useTranslations("workspace.members.manageAccess");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRoleId, setPendingRoleId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const protectedRoles = currentRoles.filter((r) => r.protected);
  const assignedIds = new Set(currentRoles.filter((r) => !r.protected).map((r) => r.id));
  const toggleableRoles = assignableRoles.map((r) => ({ ...r, assigned: assignedIds.has(r.id) }));

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setError(null);
      setPendingRoleId(null);
    }
  }

  function handleToggle(role: { id: string; assigned: boolean }) {
    setError(null);
    setPendingRoleId(role.id);
    startTransition(async () => {
      const result = role.assigned
        ? await unassignMemberRoleAction(member.userId, role.id)
        : await assignMemberRoleAction(member.userId, role.id);
      setPendingRoleId(null);
      if (!result.ok) {
        setError(t.has(`errors.${result.reason}`) ? t(`errors.${result.reason}`) : t("errors.generic"));
        return;
      }
      router.refresh();
    });
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm">
          <ShieldCheck aria-hidden="true" className="size-4" />
          {t("trigger")}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("title", { name: member.name })}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>
        <FormContainer width="narrow" className="px-4">
          <div className="flex flex-col gap-4">
            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            <div className="flex flex-col gap-2">
              <h4 className="text-sm font-medium">{t("currentSectionTitle")}</h4>
              {currentRoles.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("noRoles")}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {protectedRoles.map((r) => (
                    <Badge key={r.id} variant="secondary">
                      {r.name}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <h4 className="text-sm font-medium">{t("assignableSectionTitle")}</h4>
              {toggleableRoles.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("noAssignableRoles")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {toggleableRoles.map((role) => (
                    <li
                      key={role.id}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <span className="text-sm">{role.name}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant={role.assigned ? "outline" : "default"}
                        disabled={isPending && pendingRoleId === role.id}
                        onClick={() => handleToggle(role)}
                      >
                        {isPending && pendingRoleId === role.id
                          ? t("updating")
                          : role.assigned
                            ? t("remove")
                            : t("assign")}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <SheetFooter className="p-0">
              <FormActions>
                <SheetClose asChild>
                  <Button type="button" variant="outline">
                    {t("done")}
                  </Button>
                </SheetClose>
              </FormActions>
            </SheetFooter>
          </div>
        </FormContainer>
      </SheetContent>
    </Sheet>
  );
}
