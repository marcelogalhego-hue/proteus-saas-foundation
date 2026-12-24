import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { listTenantMembers } from "@proteus/directory/server";
import { createInviteService } from "@proteus/invites/server";
import { AccessDeniedError } from "@proteus/access";
import { authorize, listAssignableRoles, requirePermission } from "@/lib/permissions";
import { listMemberRoles } from "@/lib/permissions";
import { AppShell } from "@/components/shell/app-shell";
import { AccessDenied } from "@/components/access/access-denied";
import { Building2, Clock, Mail, Users } from "lucide-react";
import { InviteMemberSheet } from "@/components/workspace/invite-member-sheet";
import { ManageAccessSheet } from "@/components/workspace/manage-access-sheet";
import { MemberIdentity } from "@/components/workspace/member-identity";
import { RoleBadgeList } from "@/components/workspace/role-badge";
import { RemoveMemberButton } from "@/components/workspace/remove-member-button";
import { RevokeInviteButton } from "@/components/workspace/revoke-invite-button";
import { Badge, LocalDateTime, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@proteus/ui";

const invites = createInviteService();

/**
 * Tenant / Workspace Administration — Members & Invitations (first slice,
 * ADR-023 directory + ADR-015 invites). Every read/write here goes through
 * the existing `resolveTenantContext` + `requirePermission`/`authorize`
 * pipeline — never a hardcoded OWNER-role check and never a special case
 * for the Platform Admin, who is authorized here only by the roles of their
 * own ACTIVE membership (ADR-033).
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
          <AccessDenied />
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

  // Manage Member Access v1 (ADR-030) — deliberately a SEPARATE, independent
  // `authorize()` check (not reused from `assignDecision` above, which is
  // gated behind `canManageInvites`): assigning/removing a member's role
  // here must not require `proteus.invite.write` too, only
  // `proteus.access.assignment.write`. `listMemberRoles`/`listAssignableRoles`
  // are both self-gated on that same permission regardless.
  const manageAccessDecision = await authorize({ actor, tenant, permission: "proteus.access.assignment.write" });
  const canManageAccess = manageAccessDecision.allowed;
  const manageAccessAssignableRoles = canManageAccess ? await listAssignableRoles({ actor, tenant }) : [];

  const [{ members }, { invites: pendingInvites }, locale] = await Promise.all([
    listTenantMembers(tenant),
    invites.listInvites(tenant, { status: "PENDING" }),
    getLocale(),
  ]);

  // One read per member — this tenant's member list is small in v1 (no
  // pagination UI yet either); a bulk read is a future optimization, not a
  // correctness requirement.
  const memberRolesById: Map<string, Awaited<ReturnType<typeof listMemberRoles>>> = canManageAccess
    ? new Map(
        await Promise.all(
          members.map(async (m) => [m.userId, await listMemberRoles({ actor, tenant, targetUserId: m.userId })] as const),
        ),
      )
    : new Map();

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
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <Users aria-hidden="true" className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{tMembers("empty")}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{tMembers("columnMember")}</TableHead>
                  {canManageAccess ? <TableHead className="hidden sm:table-cell">{tMembers("columnRoles")}</TableHead> : null}
                  {canManageAccess ? (
                    <TableHead className="w-0 pr-4 text-right">
                      <span className="sr-only">{tMembers("columnActions")}</span>
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => {
                  const roles = memberRolesById.get(member.userId) ?? [];
                  return (
                    <TableRow key={member.userId}>
                      <TableCell className="max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none">
                        <MemberIdentity name={member.name} email={member.email} />
                        {/* On phones the Roles column is hidden; roles sit under the member instead. */}
                        {canManageAccess ? (
                          <div className="mt-2 pl-11 sm:hidden">
                            <RoleBadgeList roles={roles} emptyLabel={tMembers("noRolesBadge")} />
                          </div>
                        ) : null}
                      </TableCell>
                      {canManageAccess ? (
                        <TableCell className="hidden py-3 whitespace-normal sm:table-cell">
                          <RoleBadgeList roles={roles} emptyLabel={tMembers("noRolesBadge")} />
                        </TableCell>
                      ) : null}
                      {canManageAccess ? (
                        <TableCell className="w-0 py-3 pr-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <ManageAccessSheet
                              member={{ userId: member.userId, name: member.name, email: member.email }}
                              currentRoles={roles}
                              assignableRoles={manageAccessAssignableRoles.map((r) => ({ id: r.id, name: r.name }))}
                            />
                            {/* Member Removal v1 (ADR-035): hidden for the actor's own row and
                                for a member holding a protected role (OWNER); the server action
                                enforces both regardless. */}
                            {member.userId !== actor.user.id && !roles.some((r) => r.protected) ? (
                              <RemoveMemberButton userId={member.userId} name={member.name} />
                            ) : null}
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium">{tMembers("invites.sectionTitle")}</h3>
          </div>
          {pendingInvites.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <Mail aria-hidden="true" className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{tMembers("invites.empty")}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{tMembers("invites.columnEmail")}</TableHead>
                  <TableHead>{tMembers("invites.columnStatus")}</TableHead>
                  <TableHead className="hidden sm:table-cell">{tMembers("invites.columnExpires")}</TableHead>
                  {canManageInvites ? <TableHead className="pr-4 text-right">{" "}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingInvites.map((invite) => (
                  <TableRow key={invite.id}>
                    <TableCell className="pl-4 font-medium whitespace-normal wrap-anywhere">{invite.emailOriginal}</TableCell>
                    <TableCell>
                      {invite.isExpired ? (
                        <Badge variant="secondary">{tMembers("invites.statusExpired")}</Badge>
                      ) : (
                        <Badge variant="outline" className="border-warning/40 bg-warning/15 text-foreground">
                          <Clock data-icon="inline-start" aria-hidden="true" className="text-warning" />
                          {tMembers("invites.statusPending")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell"><LocalDateTime value={invite.expiresAt} locale={locale} /></TableCell>
                    {canManageInvites ? (
                      <TableCell className="pr-4 text-right">
                        <RevokeInviteButton inviteId={invite.id} email={invite.emailOriginal} />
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
