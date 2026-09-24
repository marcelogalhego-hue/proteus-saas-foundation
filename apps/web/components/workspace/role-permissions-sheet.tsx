"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeyRound } from "lucide-react";

import { grantRolePermissionAction, revokeRolePermissionAction } from "@/app/actions/tenant-role-permissions";
import {
  Button,
  FormActions,
  FormContainer,
  FormSection,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@proteus/ui";

/**
 * Manage Tenant Role Permissions v1 (ADR-031) — grants/removes a REGISTERED
 * permission on one ordinary role via `grantRolePermissionAction`/
 * `revokeRolePermissionAction`, both of which independently re-check
 * `proteus.access.role.write` server-side. This component only decides what
 * to render, never the enforcement (same posture as `ManageAccessSheet`).
 *
 * `permissionsByNamespace` is computed page-side, generically, from the
 * active permission registry (`permissionRegistry.list()`) — Foundation and
 * Product permissions alike, grouped only by their namespace string. Nothing
 * here hardcodes a namespace, a permission id, or a Product domain.
 */
export function RolePermissionsSheet({
  role,
  permissionsByNamespace,
}: {
  role: { id: string; name: string; permissionIds: readonly string[] };
  permissionsByNamespace: ReadonlyArray<{
    namespace: string;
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
    });
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm">
          <KeyRound aria-hidden="true" className="size-4" />
          {t("editPermissions")}
        </Button>
      </SheetTrigger>
      {/* Header, error and footer stay fixed; only the permission list scrolls.
          `gap-0` drops SheetContent's own gap so the three regions sit flush. */}
      <SheetContent className="gap-0">
        <SheetHeader className="shrink-0 pr-12">
          <SheetTitle>{t("permissionsSheet.title", { name: role.name })}</SheetTitle>
          <SheetDescription>{t("permissionsSheet.description")}</SheetDescription>
        </SheetHeader>
        {error ? (
          <FormContainer width="narrow" className="shrink-0 px-4 pb-2">
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          </FormContainer>
        ) : null}
        <div data-slot="role-permissions-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <FormContainer width="narrow" className="px-4 pb-4">
            <div className="flex flex-col gap-6">
              {permissionsByNamespace.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("permissionsSheet.empty")}</p>
              ) : (
                permissionsByNamespace.map((group) => (
                  <FormSection key={group.namespace} heading={group.namespace}>
                    <ul className="flex flex-col gap-2">
                      {group.permissions.map((permission) => {
                        const isGranted = granted.has(permission.id);
                        return (
                          <li
                            key={permission.id}
                            className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
                          >
                            <div className="flex min-w-0 flex-col">
                              <span className="text-sm font-medium break-all">{permission.id}</span>
                              <span className="text-sm text-muted-foreground">{permission.description}</span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              className="shrink-0"
                              variant={isGranted ? "outline" : "default"}
                              disabled={isPending && pendingId === permission.id}
                              onClick={() => handleToggle(permission.id, isGranted)}
                            >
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
                  </FormSection>
                ))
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
