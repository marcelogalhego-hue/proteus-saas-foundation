import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { listTenantMembers } from "@proteus/directory/server";
import { createInviteService } from "@proteus/invites/server";
import { AccessDeniedError } from "@proteus/access";
import { authorize, listAssignableRoles, requirePermission } from "@/lib/permissions";
import { AppShell } from "@/components/shell/app-shell";
import { InviteMemberSheet } from "@/components/workspace/invite-member-sheet";
import { RevokeInviteButton } from "@/components/workspace/revoke-invite-button";
import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@proteus/ui";

const invites = createInviteService();

/**
 * Tenant / Workspace Administration — Members & Invitations (first slice,
 * ADR-023 directory + ADR-015 invites). Every read/write here goes through
 * the existing `resolveTenantContext` + `requirePermission`/`authorize`
 * pipeline — never a hardcoded OWNER-role check, never a fabricated
 * membership for the Platform Admin override (both are handled
 * transparently by `@proteus/access`'s `authorize()`, independent of how
 * this `TenantContext` was resolved — see `packages/tenancy`'s
 * `accessBasis` doc comment).
 */
export default async function WorkspaceMembersPage() {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) {
    redirect("/login");
  }

  const t = await getTranslations("workspace");
  const tMembers = await getTranslations("workspace.members");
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
    await requirePermission({ actor, tenant, permission: "proteus.directory.read" });
    await requirePermission({ actor, tenant, permission: "proteus.invite.read" });
  } catch (err) {
    if (err instanceof AccessDeniedError) {
      return (
        <AppShell pageTitle={t("title")} user={shellUser}>
          <div className="mx-auto flex max-w-2xl flex-col gap-2 px-4 py-10 text-center sm:px-6 lg:px-8">
            <h2 className="text-lg font-semibold tracking-tight">{t("accessDenied.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("accessDenied.description")}</p>
          </div>
        </AppShell>
      );
    }
    throw err;
  }

  // Non-throwing: decides only whether to render the "Invite member"
  // affordance and the per-row revoke button. The actions themselves
  // (`app/actions/tenant-invites.ts`) independently re-check this same
  // permission — hiding these controls is UX only, never the enforcement.
  const inviteDecision = await authorize({ actor, tenant, permission: "proteus.invite.write" });
  const canManageInvites = inviteDecision.allowed;

  // Offering a role at invite time additionally needs
  // `proteus.access.assignment.write` (the action re-enforces it). Only then
  // do we read the tenant's assignable roles — the same set Invites accepts
  // (never OWNER / system / grants-all), tenant-isolated by construction.
  const assignDecision = canManageInvites
    ? await authorize({ actor, tenant, permission: "proteus.access.assignment.write" })
    : null;
  const assignableRoles = assignDecision?.allowed
    ? await listAssignableRoles({ actor, tenant })
    : [];

  const [{ members }, { invites: pendingInvites }, locale] = await Promise.all([
    listTenantMembers(tenant),
    invites.listInvites(tenant, { status: "PENDING" }),
    getLocale(),
  ]);

  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <AppShell pageTitle={t("title")} user={shellUser}>
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          {canManageInvites ? (
            <InviteMemberSheet roles={assignableRoles.map((r) => ({ id: r.id, name: r.name }))} />
          ) : null}
        </div>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium">{tMembers("sectionTitle")}</h3>
          </div>
          {members.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">{tMembers("empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tMembers("columnName")}</TableHead>
                  <TableHead>{tMembers("columnEmail")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.userId}>
                    <TableCell className="font-medium">{member.name}</TableCell>
                    <TableCell className="text-muted-foreground">{member.email}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium">{tMembers("invites.sectionTitle")}</h3>
          </div>
          {pendingInvites.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">{tMembers("invites.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tMembers("invites.columnEmail")}</TableHead>
                  <TableHead>{tMembers("invites.columnStatus")}</TableHead>
                  <TableHead>{tMembers("invites.columnExpires")}</TableHead>
                  {canManageInvites ? <TableHead className="text-right">{" "}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingInvites.map((invite) => (
                  <TableRow key={invite.id}>
                    <TableCell className="font-medium">{invite.emailOriginal}</TableCell>
                    <TableCell>
                      {invite.isExpired ? (
                        <Badge variant="secondary">{tMembers("invites.statusExpired")}</Badge>
                      ) : (
                        <Badge className="border-transparent bg-warning/15 text-warning">
                          {tMembers("invites.statusPending")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{dateFormatter.format(invite.expiresAt)}</TableCell>
                    {canManageInvites ? (
                      <TableCell className="text-right">
                        <RevokeInviteButton inviteId={invite.id} />
                      </TableCell>
                    ) : null}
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
