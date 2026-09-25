"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2, Circle, CircleAlert, KeyRound, Layers, Loader2, Package } from "lucide-react";

import { grantRolePermissionAction, revokeRolePermissionAction } from "@/app/actions/tenant-role-permissions";
import {
  Badge,
  Button,
  FormActions,
  FormContainer,
  toast,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@proteus/ui";
import { RoleBadge } from "@/components/workspace/role-badge";
import { cn } from "@/lib/utils";

/**
 * Manage Tenant Role Permissions v1 (ADR-031) — grants/removes a REGISTERED
 * permission on one ordinary role via `grantRolePermissionAction`/
 * `revokeRolePermissionAction`, both of which independently re-check
 * `proteus.access.role.write` server-side. This component only decides what
 * to render, never the enforcement (same posture as `ManageAccessSheet`).
 *
 * `permissionsByNamespace` is computed page-side, generically, from the
 * active permission registry (`permissionRegistry.list()`) — Foundation and
 * Product permissions alike, grouped only by their namespace string. Each
 * group carries an `origin` ("foundation" | "product") derived page-side from
 * `foundationPermissionIds`; it only picks a label/tone. Nothing here
 * hardcodes a namespace, a permission id, or a Product domain.
 */
export function RolePermissionsSheet({
  role,
  permissionsByNamespace,
}: {
  role: { id: string; key?: string; name: string; permissionIds: readonly string[] };
  permissionsByNamespace: ReadonlyArray<{
    namespace: string;
    origin: "foundation" | "product";
    permissions: ReadonlyArray<{ id: string; description: string }>;
  }>;
}) {
  const t = useTranslations("workspace.roles");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const granted = new Set(role.permissionIds);
  const total = permissionsByNamespace.reduce((n, g) => n + g.permissions.length, 0);
  const grantedCount = permissionsByNamespace.reduce((n, g) => n + g.permissions.filter((p) => granted.has(p.id)).length, 0);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setError(null);
      setPendingId(null);
    }
  }

  function handleToggle(permissionId: string, isGranted: boolean) {
    setError(null);
    setPendingId(permissionId);
    startTransition(async () => {
      const result = isGranted
        ? await revokeRolePermissionAction(role.id, permissionId)
        : await grantRolePermissionAction(role.id, permissionId);
      setPendingId(null);
      if (!result.ok) {
        setError(
          t.has(`permissionsSheet.errors.${result.reason}`)
            ? t(`permissionsSheet.errors.${result.reason}`)
            : t("permissionsSheet.errors.generic"),
        );
        return;
      }
      router.refresh();
      // Only after the server confirmed the change (result.ok).
      toast({
        variant: "success",
        title: isGranted ? t("permissionsSheet.revokedTitle") : t("permissionsSheet.grantedTitle"),
        description: isGranted
          ? t("permissionsSheet.revokedDescription", { permission: permissionId, role: role.name })
          : t("permissionsSheet.grantedDescription", { permission: permissionId, role: role.name }),
      });
    });
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" aria-label={t("editPermissionsLabel", { name: role.name })}>
          <KeyRound aria-hidden="true" />
          {/* Icon-only on phones (the aria-label still names the role); labelled from sm up. */}
          <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("editPermissions")}</span>
        </Button>
      </SheetTrigger>
      {/* Header, error and footer stay fixed; only the permission list scrolls.
          `gap-0` drops SheetContent's own gap so the three regions sit flush. */}
      <SheetContent className="gap-0">
        <SheetHeader className="shrink-0 gap-4 border-b border-border pr-12">
          <div className="flex flex-col gap-0.5">
            <SheetTitle>
              {t("permissionsSheet.title")}
              <span className="sr-only"> — {role.name}</span>
            </SheetTitle>
            <SheetDescription>{t("permissionsSheet.description")}</SheetDescription>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <RoleBadge role={{ key: role.key, name: role.name, protected: false }} />
            <span className="text-sm text-muted-foreground">
              {t("permissionsSheet.summary", { granted: grantedCount, total })}
            </span>
          </div>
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
        <div data-slot="role-permissions-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <FormContainer width="narrow" className="px-4 py-4">
            <div className="flex flex-col gap-6">
              {permissionsByNamespace.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("permissionsSheet.empty")}</p>
              ) : (
                permissionsByNamespace.map((group) => {
                  const headingId = `role-permissions-${group.namespace}`;
                  const groupGranted = group.permissions.filter((p) => granted.has(p.id)).length;
                  return (
                    <section key={group.namespace} aria-labelledby={headingId} className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <h3 id={headingId} className="truncate font-mono text-xs font-medium text-muted-foreground">
                            {group.namespace}
                          </h3>
                          <Badge
                            data-origin={group.origin}
                            variant={group.origin === "product" ? "outline" : "secondary"}
                            className={group.origin === "product" ? "border-primary/40 bg-primary/10 text-foreground" : undefined}
                          >
                            {group.origin === "product" ? (
                              <Package data-icon="inline-start" aria-hidden="true" className="text-primary" />
                            ) : (
                              <Layers data-icon="inline-start" aria-hidden="true" />
                            )}
                            {group.origin === "product" ? t("permissionsSheet.originProduct") : t("permissionsSheet.originFoundation")}
                          </Badge>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {groupGranted}/{group.permissions.length}
                        </span>
                      </div>
                      <ul className="flex flex-col gap-2">
                        {group.permissions.map((permission) => {
                          const isGranted = granted.has(permission.id);
                          return (
                            <li
                              key={permission.id}
                              data-granted={isGranted ? "true" : "false"}
                              className={cn(
                                "flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                                isGranted ? "border-primary/40 bg-primary/5" : "border-border",
                              )}
                            >
                              <div className="flex min-w-0 items-start gap-2">
                                {isGranted ? (
                                  <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                                ) : (
                                  <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                )}
                                <div className="flex min-w-0 flex-col gap-0.5">
                                  <span className="text-sm font-medium text-foreground">{permission.description}</span>
                                  <span className="font-mono text-xs text-muted-foreground break-all">{permission.id}</span>
                                  {isGranted ? <span className="sr-only">{t("permissionsSheet.grantedStatus")}</span> : null}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                className="shrink-0"
                                variant={isGranted ? "outline" : "default"}
                                disabled={isPending && pendingId === permission.id}
                                aria-busy={(isPending && pendingId === permission.id) || undefined}
                                onClick={() => handleToggle(permission.id, isGranted)}
                              >
                                {isPending && pendingId === permission.id ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                                {isPending && pendingId === permission.id
                                  ? t("permissionsSheet.updating")
                                  : isGranted
                                    ? t("permissionsSheet.remove")
                                    : t("permissionsSheet.grant")}
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })
              )}
            </div>
          </FormContainer>
        </div>
        <SheetFooter className="mt-0 shrink-0 border-t border-border">
          <FormActions>
            <SheetClose asChild>
              <Button type="button" variant="outline">
                {t("permissionsSheet.done")}
              </Button>
            </SheetClose>
          </FormActions>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
