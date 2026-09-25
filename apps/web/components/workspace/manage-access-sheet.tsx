"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, Circle, CircleAlert, Info, Loader2, ShieldCheck } from "lucide-react";

import { assignMemberRoleAction, unassignMemberRoleAction } from "@/app/actions/tenant-members";
import { Button, FormActions, FormContainer, Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger, toast } from "@proteus/ui";
import { MemberIdentity } from "@/components/workspace/member-identity";
import { RoleBadgeList } from "@/components/workspace/role-badge";
import { cn } from "@/lib/utils";

/**
 * Manage Member Access v1 (ADR-030) — assigns/removes this member's roles
 * via `assignMemberRoleAction`/`unassignMemberRoleAction`, both of which
 * independently re-check `proteus.access.assignment.write` server-side.
 * This component only decides what to render, never the enforcement (same
 * posture as `InviteMemberSheet`/`RevokeInviteButton`).
 *
 * `currentRoles` includes EVERY role the member already holds — both
 * `protected` ones (OWNER, system, or grants-all) and ordinary ones
 * (ADMIN/MEMBER/custom) — all shown as read-only badges under "Current roles".
 * A protected role never carries a remove control, so this screen can never
 * offer an OWNER assignment/removal/transfer; `assignableRoles` never
 * contains a protected role to begin with (`listAssignableRoles`), so
 * "assign" never can either. When the member holds ANY protected role, the
 * "Available roles" toggle list is hidden entirely (a note explains why) —
 * additional ordinary roles would be redundant for someone who already has
 * full (OWNER) or otherwise-protected access, and are never offered.
 */
export function ManageAccessSheet({
  member,
  currentRoles,
  assignableRoles,
}: {
  member: { userId: string; name: string; email: string };
  currentRoles: ReadonlyArray<{ id: string; key?: string; name: string; protected: boolean }>;
  assignableRoles: ReadonlyArray<{ id: string; name: string }>;
}) {
  const t = useTranslations("workspace.members.manageAccess");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRoleId, setPendingRoleId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const hasProtectedRole = currentRoles.some((r) => r.protected);
  const assignedIds = new Set(currentRoles.filter((r) => !r.protected).map((r) => r.id));
  const toggleableRoles = assignableRoles.map((r) => ({ ...r, assigned: assignedIds.has(r.id) }));

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setError(null);
      setPendingRoleId(null);
    }
  }

  function handleToggle(role: { id: string; name: string; assigned: boolean }) {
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
      // Only after the server confirmed the change (result.ok).
      toast({
        variant: "success",
        title: role.assigned ? t("removedTitle") : t("assignedTitle"),
        description: role.assigned
          ? t("removedDescription", { role: role.name, name: member.name })
          : t("assignedDescription", { role: role.name, name: member.name }),
      });
    });
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" aria-label={t("triggerLabel", { name: member.name })}>
          <ShieldCheck aria-hidden="true" />
          {/* Icon-only on phones (the aria-label still names the member); labelled from sm up. */}
          <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("trigger")}</span>
        </Button>
      </SheetTrigger>
      {/* Header, error and footer stay fixed; only the role sections scroll.
          `gap-0` drops SheetContent's own gap so the three regions sit flush. */}
      <SheetContent className="gap-0">
        <SheetHeader className="shrink-0 gap-4 border-b border-border pr-12">
          <div className="flex flex-col gap-0.5">
            <SheetTitle>
              {t("title")}
              <span className="sr-only"> — {member.name}</span>
            </SheetTitle>
            <SheetDescription>{t("description")}</SheetDescription>
          </div>
          <MemberIdentity name={member.name} email={member.email} size="lg" />
        </SheetHeader>
        {error ? (
          <FormContainer width="narrow" className="shrink-0 px-4 pt-3">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span>{error}</span>
            </div>
          </FormContainer>
        ) : null}
        <div data-slot="manage-access-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <FormContainer width="narrow" className="px-4 py-4">
            <div className="flex flex-col gap-6">
              <section aria-labelledby="manage-access-current" className="flex flex-col gap-2">
                <h3 id="manage-access-current" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {t("currentSectionTitle")}
                </h3>
                {currentRoles.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("noRoles")}</p>
                ) : (
                  <RoleBadgeList roles={currentRoles} emptyLabel={t("noRoles")} />
                )}
              </section>

              <section aria-labelledby="manage-access-available" className="flex flex-col gap-2">
                <h3 id="manage-access-available" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {t("assignableSectionTitle")}
                </h3>
                {hasProtectedRole ? (
                  <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>{t("protectedMemberNote")}</span>
                  </p>
                ) : toggleableRoles.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("noAssignableRoles")}</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {toggleableRoles.map((role) => (
                      <li
                        key={role.id}
                        data-assigned={role.assigned ? "true" : "false"}
                        className={cn(
                          "flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                          role.assigned ? "border-primary/40 bg-primary/5" : "border-border",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {role.assigned ? (
                            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-primary" />
                          ) : (
                            <Circle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className="min-w-0 text-sm font-medium break-words">{role.name}</span>
                          {role.assigned ? <span className="sr-only">{t("assignedStatus")}</span> : null}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          className="shrink-0"
                          variant={role.assigned ? "outline" : "default"}
                          disabled={isPending && pendingRoleId === role.id}
                          aria-busy={(isPending && pendingRoleId === role.id) || undefined}
                          onClick={() => handleToggle(role)}
                        >
                          {isPending && pendingRoleId === role.id ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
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
              </section>
            </div>
          </FormContainer>
        </div>
        <SheetFooter className="mt-0 shrink-0 border-t border-border">
          <FormActions>
            <SheetClose asChild>
              <Button type="button" variant="outline">
                {t("done")}
              </Button>
            </SheetClose>
          </FormActions>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
