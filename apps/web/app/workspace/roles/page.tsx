import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { AccessDeniedError } from "@proteus/access";
import { listTenantRoles, permissionRegistry, requirePermission } from "@/lib/permissions";
import { AppShell } from "@/components/shell/app-shell";
import { RolePermissionsSheet } from "@/components/workspace/role-permissions-sheet";
import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@proteus/ui";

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
  const tCommon = await getTranslations("workspace");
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
          <div className="mx-auto flex max-w-2xl flex-col gap-2 px-4 py-10 text-center sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold tracking-tight">{tCommon("accessDenied.title")}</h2>
            <p className="text-sm text-muted-foreground">{tCommon("accessDenied.description")}</p>
          </div>
        </AppShell>
      );
    }
    throw err;
  }

  const roles = await listTenantRoles({ actor, tenant });

  // Generic grouping by namespace, straight from the active registry —
  // Foundation and Product permissions alike, no namespace hardcoded here.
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
      permissions: permissions.slice().sort((a, b) => a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => a.namespace.localeCompare(b.namespace));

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
            <p className="px-4 py-6 text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("columnName")}</TableHead>
                  <TableHead className="text-right">{" "}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roles.map((role) => (
                  <TableRow key={role.id}>
                    <TableCell className="font-medium">{role.name}</TableCell>
                    <TableCell className="text-right">
                      {role.protected ? (
                        <Badge variant="secondary">
                          {role.grantsAllInTenant ? t("grantsAllBadge") : t("protectedBadge")}
                        </Badge>
                      ) : (
                        <RolePermissionsSheet
                          role={{ id: role.id, name: role.name, permissionIds: role.permissionIds }}
                          permissionsByNamespace={permissionsByNamespace}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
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

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-2 px-4 py-10 text-center sm:px-6 lg:px-8">
      <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
