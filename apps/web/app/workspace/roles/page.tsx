import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { AccessDeniedError } from "@proteus/access";
import { foundationPermissionIds, listTenantRoles, permissionRegistry, requirePermission } from "@/lib/permissions";
import { AppShell } from "@/components/shell/app-shell";
import { RolePermissionsSheet } from "@/components/workspace/role-permissions-sheet";
import { RoleBadge } from "@/components/workspace/role-badge";
import { Building2, KeyRound, Lock } from "lucide-react";
import { AccessDenied } from "@/components/access/access-denied";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@proteus/ui";

/**
 * Manage Tenant Role Permissions v1 (ADR-031) — lists every role in this
 * tenant and lets an authorized actor (OWNER by default; anyone else
 * explicitly granted `proteus.access.role.write`, or an eligible Platform
 * Admin via the existing cross-tenant override) inspect and edit which
 * REGISTERED permissions an ordinary role grants.
 *
 * The whole page — list AND edit — is gated on ONE permission,
 * `proteus.access.role.write`: there is no separate "read" permission in
 * ADR-012's vocabulary, and seeing a role's permission grants is itself
 * sensitive RBAC configuration. OWNER, any system role, and any
 * `grantsAllInTenant` role are never offered an edit action — they manage
 * permissions implicitly and `grantPermissionToRole`/`revokePermissionFromRole`
 * refuse them unconditionally regardless.
 */
export default async function WorkspaceRolesPage() {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) {
    redirect("/login");
  }

  const t = await getTranslations("workspace.roles");
  const shellUser = {
    name: actor.user.name,
    email: actor.user.email,
    emailVerified: actor.user.emailVerified,
  };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) {
    return (
      <AppShell pageTitle={t("title")} user={shellUser}>
        <TenantUnavailableNotice reason={resolution.reason} />
      </AppShell>
    );
  }
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.access.role.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) {
      return (
        <AppShell pageTitle={t("title")} user={shellUser}>
          <AccessDenied />
        </AppShell>
      );
    }
    throw err;
  }

  const roles = await listTenantRoles({ actor, tenant });

  // Generic grouping by namespace, straight from the active registry —
  // Foundation and Product permissions alike, no namespace hardcoded here.
  // A group's origin comes from `foundationPermissionIds` (the Foundation
  // lists composed in lib/permissions.ts); Foundation groups are listed first.
  const permissionsByNamespace = Object.entries(
    permissionRegistry
      .list()
      .reduce<Record<string, { id: string; description: string }[]>>((acc, d) => {
        (acc[d.namespace] ??= []).push({ id: d.id, description: d.description });
        return acc;
      }, {}),
  )
    .map(([namespace, permissions]) => ({
      namespace,
      origin: permissions.every((p) => foundationPermissionIds.has(p.id)) ? ("foundation" as const) : ("product" as const),
      permissions: permissions.slice().sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => (a.origin === b.origin ? a.namespace.localeCompare(b.namespace) : a.origin === "foundation" ? -1 : 1));

  return (
    <AppShell pageTitle={t("title")} user={shellUser}>
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium">{t("sectionTitle")}</h3>
          </div>
          {roles.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <KeyRound aria-hidden="true" className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t("empty")}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t("columnName")}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t("columnPermissions")}</TableHead>
                  <TableHead className="w-0 pr-4 text-right">
                    <span className="sr-only">{t("columnActions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roles.map((role) => {
                  const summary = role.grantsAllInTenant
                    ? t("grantsAllBadge")
                    : role.protected
                      ? t("protectedBadge")
                      : t("permissionCount", { count: role.permissionIds.length });
                  return (
                    <TableRow key={role.id}>
                      <TableCell className="max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none">
                        <RoleBadge role={{ key: role.key, name: role.name, protected: role.protected }} />
                        {/* On phones the Permissions column is hidden; the summary sits under the role instead. */}
                        <p className="mt-1 text-sm text-muted-foreground sm:hidden">{summary}</p>
                      </TableCell>
                      <TableCell className="hidden py-3 text-sm text-muted-foreground sm:table-cell">{summary}</TableCell>
                      <TableCell className="w-0 py-3 pr-4 text-right">
                        {role.protected ? (
                          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Lock aria-hidden="true" className="size-3.5" />
                            <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("notEditable")}</span>
                          </span>
                        ) : (
                          <RolePermissionsSheet
                            role={{ id: role.id, key: role.key, name: role.name, permissionIds: role.permissionIds }}
                            permissionsByNamespace={permissionsByNamespace}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </AppShell>
  );
}

async function TenantUnavailableNotice({ reason }: { reason: TenantDenyReason }) {
  const t = await getTranslations("workspace.tenantUnavailable");
  const description =
    reason === "NO_TENANT_MEMBERSHIP"
      ? t("noMembership")
      : reason === "TENANT_SELECTION_REQUIRED"
        ? t("selectionRequired")
        : t("generic");

  // Same page-level state treatment as <AccessDenied />.
  return (
    <div role="status" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Building2 className="size-6" />
      </span>
      <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
