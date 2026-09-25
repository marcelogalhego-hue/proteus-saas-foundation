// Scenarios for the admin screens and states covered by Admin UI Polish v1
// (docs/design/ADMIN_UI_POLISH_V1.md). Client components are the REAL app
// components (transpiled by run.mjs). Parts that are async Server Components
// — page tables, <AccessDenied />, the tenant notice, the email banner — are
// MIRRORED below from their source files; keep them in sync when those
// files change (each mirror names its source).

export async function buildScenarios({ load, pkg, messages, toastClasses }) {
  const imp = (s) => import(pkg(s));
  const { jsx, jsxs } = await imp("react/jsx-runtime");
  const { renderToStaticMarkup } = await imp("react-dom/server");
  const { NextIntlClientProvider, useTranslations } = await imp("next-intl");
  const { ThemeProvider } = await imp("next-themes");
  const L = await imp("lucide-react");
  const UI = await load("ui-shim");
  const { Sidebar } = await load("components/shell/sidebar");
  const { Topbar } = await load("components/shell/topbar");
  const { PresetProvider } = await load("components/theme/preset-provider");
  const { FOUNDATION_THEME_PRESETS } = await load("components/theme/preset-constants");
  const { MemberIdentity } = await load("components/workspace/member-identity");
  const { RoleBadge, RoleBadgeList } = await load("components/workspace/role-badge");
  const { ManageAccessSheet } = await load("components/workspace/manage-access-sheet");
  const { RolePermissionsSheet } = await load("components/workspace/role-permissions-sheet");
  const { InviteMemberSheet } = await load("components/workspace/invite-member-sheet");
  const { RevokeInviteButton } = await load("components/workspace/revoke-invite-button");

  // ---- sample data (no real tenant data) --------------------------------
  const R = {
    owner: { id: "r-owner", key: "owner", name: "Owner", protected: true },
    admin: { id: "r-admin", key: "admin", name: "Admin", protected: false },
    member: { id: "r-member", key: "member", name: "Member", protected: false },
    pilot: { id: "r-pilot", key: "pilot", name: "Pilot", protected: false },
  };
  const assignable = [R.admin, R.member, R.pilot].map(({ id, name }) => ({ id, name }));
  const members = [
    { userId: "u1", name: "Jordan Rivera", email: "jordan@example.com", roles: [R.owner] },
    { userId: "u2", name: "Ana Souza", email: "ana.souza@example.com", roles: [R.admin] },
    { userId: "u3", name: "Bruno Lima", email: "bruno@example.com", roles: [R.member, R.pilot] },
    { userId: "u4", name: "Maximiliano Bartholomeu de Albuquerque", email: "maximiliano.bartholomeu.albuquerque@very-long-company-domain.example.com", roles: [] },
  ];
  const invites = [
    { id: "i1", email: "new.hire@example.com", expired: false },
    { id: "i2", email: "old.invite@example.com", expired: true },
  ];
  const permissionGroups = [
    { namespace: "proteus", origin: "foundation", permissions: [
      { id: "proteus.access.assignment.write", description: "Assign and unassign tenant roles to and from users." },
      { id: "proteus.access.role.write", description: "Create tenant roles and change which permissions a role grants." },
      { id: "proteus.directory.read", description: "List and view tenant member directory entries (safe display identity only)." },
      { id: "proteus.invite.write", description: "Create, revoke, and resend tenant invitations." },
    ] },
    { namespace: "acme", origin: "product", permissions: [
      { id: "acme.mission.read", description: "View missions and their evidence." },
      { id: "acme.evidence_package.export_signed", description: "Export a signed evidence package for external auditors." },
    ] },
  ];
  const tableRoles = [
    { id: "r-admin", key: "admin", name: "Admin", protected: false, grantsAllInTenant: false, permissionIds: ["proteus.directory.read", "proteus.invite.write", "acme.mission.read"] },
    { id: "r-member", key: "member", name: "Member", protected: false, grantsAllInTenant: false, permissionIds: [] },
    { id: "r-owner", key: "owner", name: "Owner", protected: true, grantsAllInTenant: true, permissionIds: [] },
    { id: "r-ext", key: "external_auditor", name: "External Auditor with Read-Only Evidence Access", protected: false, grantsAllInTenant: false, permissionIds: ["acme.evidence_package.export_signed"] },
  ];

  // ---- mirrors ------------------------------------------------------------
  const { Table, TableHeader, TableRow, TableHead, TableBody, TableCell, Badge, Button } = UI;

  // components/shell/email-verification-banner.tsx
  function Banner({ m }) {
    return jsxs("div", { className: "flex flex-col items-start gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between", children: [
      jsxs("div", { className: "flex items-center gap-2 text-foreground", children: [jsx(L.TriangleAlert, { "aria-hidden": "true", className: "size-4 shrink-0 text-warning" }), jsx("span", { children: m.shell.emailVerificationBanner.message })] }),
      jsx(Button, { type: "button", variant: "outline", size: "sm", children: m.auth?.verifyEmail?.resend ?? "Resend verification email" }),
    ] });
  }
  // components/access/access-denied.tsx and TenantUnavailableNotice (members/roles page.tsx)
  function PageState({ icon, role, title, description }) {
    return jsxs("div", { role, className: "mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center", children: [
      jsx("span", { "aria-hidden": "true", className: "flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground", children: jsx(icon, { className: "size-6" }) }),
      jsx("h2", { className: "text-lg font-semibold tracking-tight", children: title }),
      jsx("p", { className: "text-sm text-muted-foreground", children: description }),
    ] });
  }
  // app/workspace/members/page.tsx (members + invitations sections, canManageAccess = canManageInvites = true)
  function MembersPage({ withInvites = true }) {
    const t = useTranslations("workspace.members"); const tw = useTranslations("workspace");
    return jsxs("div", { className: "mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8", children: [
      jsxs("div", { className: "flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between", children: [
        jsxs("div", { children: [jsx("h2", { className: "text-xl font-semibold tracking-tight", children: tw("title") }), jsx("p", { className: "text-sm text-muted-foreground", children: tw("subtitle") })] }),
        jsx(InviteMemberSheet, { roles: assignable }),
      ] }),
      jsxs("section", { className: "rounded-lg border border-border bg-card", children: [
        jsx("div", { className: "border-b border-border px-4 py-3", children: jsx("h3", { className: "text-sm font-medium", children: t("sectionTitle") }) }),
        jsxs(Table, { children: [
          jsx(TableHeader, { children: jsxs(TableRow, { children: [
            jsx(TableHead, { className: "pl-4", children: t("columnMember") }),
            jsx(TableHead, { className: "hidden sm:table-cell", children: t("columnRoles") }),
            jsx(TableHead, { className: "w-0 pr-4 text-right", children: jsx("span", { className: "sr-only", children: t("columnActions") }) }),
          ] }) }),
          jsx(TableBody, { children: members.map((mb) => jsxs(TableRow, { children: [
            jsxs(TableCell, { className: "max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none", children: [
              jsx(MemberIdentity, { name: mb.name, email: mb.email }),
              jsx("div", { className: "mt-2 pl-11 sm:hidden", children: jsx(RoleBadgeList, { roles: mb.roles, emptyLabel: t("noRolesBadge") }) }),
            ] }),
            jsx(TableCell, { className: "hidden py-3 whitespace-normal sm:table-cell", children: jsx(RoleBadgeList, { roles: mb.roles, emptyLabel: t("noRolesBadge") }) }),
            jsx(TableCell, { className: "w-0 py-3 pr-4 text-right", children: jsx(ManageAccessSheet, { member: mb, currentRoles: mb.roles, assignableRoles: assignable }) }),
          ] }, mb.userId)) }),
        ] }),
      ] }),
      jsxs("section", { className: "rounded-lg border border-border bg-card", children: [
        jsx("div", { className: "border-b border-border px-4 py-3", children: jsx("h3", { className: "text-sm font-medium", children: t("invites.sectionTitle") }) }),
        withInvites
          ? jsxs(Table, { children: [
            jsx(TableHeader, { children: jsxs(TableRow, { children: [
              jsx(TableHead, { className: "pl-4", children: t("invites.columnEmail") }),
              jsx(TableHead, { children: t("invites.columnStatus") }),
              jsx(TableHead, { className: "hidden sm:table-cell", children: t("invites.columnExpires") }),
              jsx(TableHead, { className: "pr-4 text-right", children: " " }),
            ] }) }),
            jsx(TableBody, { children: invites.map((inv) => jsxs(TableRow, { children: [
              jsx(TableCell, { className: "pl-4 font-medium whitespace-normal wrap-anywhere", children: inv.email }),
              jsx(TableCell, { children: inv.expired
                ? jsx(Badge, { variant: "secondary", children: t("invites.statusExpired") })
                : jsxs(Badge, { variant: "outline", className: "border-warning/40 bg-warning/15 text-foreground", children: [jsx(L.Clock, { "data-icon": "inline-start", "aria-hidden": "true", className: "text-warning" }), t("invites.statusPending")] }) }),
              jsx(TableCell, { className: "hidden text-muted-foreground sm:table-cell", children: "Sep 30, 2026, 10:00 AM" }),
              jsx(TableCell, { className: "pr-4 text-right", children: jsx(RevokeInviteButton, { inviteId: inv.id, email: inv.email }) }),
            ] }, inv.id)) }),
          ] })
          : jsxs("div", { className: "flex flex-col items-center gap-2 px-4 py-10 text-center", children: [jsx(L.Mail, { "aria-hidden": "true", className: "size-5 text-muted-foreground" }), jsx("p", { className: "text-sm text-muted-foreground", children: t("invites.empty") })] }),
      ] }),
    ] });
  }
  // app/workspace/roles/page.tsx (roles section)
  function RolesPage() {
    const t = useTranslations("workspace.roles");
    return jsxs("div", { className: "mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8", children: [
      jsxs("div", { children: [jsx("h2", { className: "text-xl font-semibold tracking-tight", children: t("title") }), jsx("p", { className: "text-sm text-muted-foreground", children: t("subtitle") })] }),
      jsxs("section", { className: "rounded-lg border border-border bg-card", children: [
        jsx("div", { className: "border-b border-border px-4 py-3", children: jsx("h3", { className: "text-sm font-medium", children: t("sectionTitle") }) }),
        jsxs(Table, { children: [
          jsx(TableHeader, { children: jsxs(TableRow, { children: [
            jsx(TableHead, { className: "pl-4", children: t("columnName") }),
            jsx(TableHead, { className: "hidden sm:table-cell", children: t("columnPermissions") }),
            jsx(TableHead, { className: "w-0 pr-4 text-right", children: jsx("span", { className: "sr-only", children: t("columnActions") }) }),
          ] }) }),
          jsx(TableBody, { children: tableRoles.map((role) => {
            const summary = role.grantsAllInTenant ? t("grantsAllBadge") : role.protected ? t("protectedBadge") : t("permissionCount", { count: role.permissionIds.length });
            return jsxs(TableRow, { children: [
              jsxs(TableCell, { className: "max-w-0 py-3 pl-4 whitespace-normal sm:max-w-none", children: [jsx(RoleBadge, { role }), jsx("p", { className: "mt-1 text-sm text-muted-foreground sm:hidden", children: summary })] }),
              jsx(TableCell, { className: "hidden py-3 text-sm text-muted-foreground sm:table-cell", children: summary }),
              jsx(TableCell, { className: "w-0 py-3 pr-4 text-right", children: role.protected
                ? jsxs("span", { className: "inline-flex items-center gap-1.5 text-sm text-muted-foreground", children: [jsx(L.Lock, { "aria-hidden": "true", className: "size-3.5" }), jsx("span", { className: "sr-only sm:not-sr-only sm:whitespace-nowrap", children: t("notEditable") })] })
                : jsx(RolePermissionsSheet, { role, permissionsByNamespace: permissionGroups }) }),
            ] }, role.id);
          }) }),
        ] }),
      ] }),
    ] });
  }
  // packages/ui/src/components/ui/toast.tsx (Radix mounts toasts client-side into the viewport)
  function toastMarkup(m, email) {
    const f = m.workspace.members.inviteForm, t = m.toast, C = toastClasses;
    const svg = (cls, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="${cls}">${body}</svg>`;
    return `<ol data-slot="toast-viewport" aria-label="${t.regionLabel} (F8)" class="${C.viewport}"><li role="status" data-slot="toast" data-variant="success" data-state="open" class="${C.toast}">`
      + svg("mt-0.5 size-4 shrink-0 text-success", '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>')
      + `<div class="flex min-w-0 flex-col gap-0.5"><div data-slot="toast-title" class="${C.title}">${f.successTitle}</div><div data-slot="toast-description" class="${C.description}">${f.successDescription.replace("{email}", email)}</div></div>`
      + `<button type="button" aria-label="${t.close}" data-slot="toast-close" class="${C.close}">${svg("size-3.5", '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>')}</button></li></ol>`;
  }

  // ---- rendering ----------------------------------------------------------
  const labelsFor = (m) => ({
    __none__: m.workspace.members.inviteForm.noRole, "r-admin": "Admin", "r-member": "Member", "r-pilot": "Pilot",
    "en-US": m.language["en-US"], "pt-BR": m.language["pt-BR"],
    light: m.appearance.colorMode.light, dark: m.appearance.colorMode.dark, system: m.appearance.colorMode.system,
    ...Object.fromEntries(FOUNDATION_THEME_PRESETS.map((p) => [p.id, p.label])),
  });
  function render(el, { locale = "en-US", open = null, seed = null, path = "/workspace/members", mode = "light" } = {}) {
    const m = messages[locale];
    globalThis.__VR__ = { open, seed, path, labels: labelsFor(m) };
    try {
      const html = renderToStaticMarkup(jsx(NextIntlClientProvider, { locale, messages: m, timeZone: "UTC", children:
        jsx(ThemeProvider, { attribute: "class", defaultTheme: mode, children:
          jsx(PresetProvider, { preset: "slate", allowUserSelection: true, catalogue: FOUNDATION_THEME_PRESETS, children: el }) }) }));
      // Drop next-themes' inline no-flash script: each static page sets data-theme/.dark on <html>
      // itself, and the script would reset it to the default mode.
      return html.replace(/<script[\s\S]*?<\/script>/g, "");
    } finally { globalThis.__VR__ = null; }
  }
  // An overlay rendered forced-open, without its own (duplicate) trigger button.
  const overlay = (el, opts) => render(el, opts).replace(/^<button[\s\S]*?<\/button>/, "");
  // components/shell/app-shell.tsx layout, around the real Sidebar + Topbar.
  function shell(opts, locale = "en-US") {
    const m = messages[locale];
    return render(jsxs("div", { className: "flex h-dvh overflow-hidden bg-background", children: [
      jsx(Sidebar, {}),
      jsxs("div", { className: "flex min-w-0 flex-1 flex-col", children: [
        jsx(Topbar, { pageTitle: m.workspace.title, user: { name: "Jordan Rivera", email: "jordan@example.com", emailVerified: true } }),
        jsx("main", { className: "flex-1 overflow-y-auto", children: jsx("div", { className: "mx-auto max-w-5xl px-4 py-6", children: jsx("div", { className: "h-40 rounded-lg border border-border bg-card" }) }) }),
        jsx("footer", { className: "shrink-0 border-t border-border bg-background px-4 py-2 text-center text-xs text-muted-foreground", children: "Powered by Proteus" }),
      ] }),
    ] }), { ...opts, locale });
  }

  const en = messages["en-US"];
  const mf = en.workspace.members;
  const membersPage = (locale = "en-US") => render(jsxs("div", { children: [jsx(Banner, { m: messages[locale] }), jsx(MembersPage, {})] }), { locale });
  const page = membersPage();
  const none = { spinner: false, invalidField: false, alert: false };

  return [
    // shell + navigation (stage 3)
    { name: "shell-closed", body: shell({}), expect: { ...none, activeNav: "Workspace", topbar: true } },
    { name: "shell-closed-ptBR", body: shell({}, "pt-BR"), expect: { ...none, activeNav: "Workspace", topbar: true } },
    { name: "shell-user-menu", body: shell({ open: "user" }), expect: { ...none, topbar: true } },
    { name: "shell-appearance", body: shell({ open: "appearance" }), expect: { ...none, topbar: true } },
    { name: "shell-mobile-nav", body: shell({ open: "mobilenav" }), expect: { ...none, activeNav: "Workspace" }, viewports: ["mobile"] },
    // pages (stages 1, 2, 4)
    { name: "members-page", body: page, expect: none },
    { name: "members-page-ptBR", body: membersPage("pt-BR"), expect: none },
    { name: "members-invites-empty", body: render(jsx(MembersPage, { withInvites: false })), expect: none },
    { name: "roles-page", body: render(jsx(RolesPage, {}), { path: "/workspace/roles" }), expect: none },
    { name: "page-access-denied", body: render(jsx(PageState, { icon: L.ShieldX, role: "alert", title: en.accessDenied.title, description: en.accessDenied.description })), expect: { ...none, alert: false } },
    { name: "page-tenant-unavailable", body: render(jsx(PageState, { icon: L.Building2, role: "status", title: en.workspace.tenantUnavailable.title, description: en.workspace.tenantUnavailable.noMembership })), expect: none },
    // sheets (stages 1, 2, 4)
    { name: "manage-access-member", body: page + overlay(jsx(ManageAccessSheet, { member: members[2], currentRoles: members[2].roles, assignableRoles: assignable }), { open: "sheet" }), expect: none },
    { name: "manage-access-owner", body: page + overlay(jsx(ManageAccessSheet, { member: members[0], currentRoles: members[0].roles, assignableRoles: assignable }), { open: "sheet" }), expect: none },
    { name: "manage-access-error-pending", body: page + overlay(jsx(ManageAccessSheet, { member: members[3], currentRoles: [], assignableRoles: assignable }), { open: "sheet", seed: { error: mf.manageAccess.errors.PERMISSION_NOT_GRANTED, pendingRoleId: "r-admin", isPending: true } }), expect: { spinner: true, invalidField: false, alert: true } },
    { name: "role-permissions", body: render(jsx(RolesPage, {})) + overlay(jsx(RolePermissionsSheet, { role: tableRoles[0], permissionsByNamespace: permissionGroups }), { open: "sheet" }), expect: none },
    { name: "invite-default", body: page + overlay(jsx(InviteMemberSheet, { roles: assignable }), { open: "sheet" }), expect: none },
    { name: "invite-field-error", body: page + overlay(jsx(InviteMemberSheet, { roles: assignable }), { open: "sheet", seed: { email: "maria@", fieldError: mf.inviteForm.errorInvalidEmail } }), expect: { spinner: false, invalidField: true, alert: false } },
    { name: "invite-form-error-pending", body: page + overlay(jsx(InviteMemberSheet, { roles: assignable }), { open: "sheet", seed: { email: "maria@example.com", formError: mf.inviteForm.errors.INVITE_RESEND_TOO_SOON, isPending: true } }), expect: { spinner: true, invalidField: false, alert: true } },
    { name: "invite-delivery-failed", body: page + overlay(jsx(InviteMemberSheet, { roles: assignable }), { open: "sheet", seed: { undeliveredAcceptUrl: "https://example.test/invite/Yc3QzN2Vt-Kx8fA91bLq0_pWmR7sTz4nV6hJ2dE5gU" } }), expect: none },
    // destructive confirmation + feedback (stage 5)
    { name: "revoke-confirm", body: page + overlay(jsx(RevokeInviteButton, { inviteId: "i1", email: invites[0].email }), { open: "dialog" }), expect: none },
    { name: "revoke-pending", body: page + overlay(jsx(RevokeInviteButton, { inviteId: "i1", email: invites[0].email }), { open: "dialog", seed: { isPending: true } }), expect: { spinner: true, invalidField: false, alert: false } },
    { name: "revoke-error", body: page + overlay(jsx(RevokeInviteButton, { inviteId: "i1", email: invites[0].email }), { open: "dialog", seed: { error: mf.invites.errors.INVITE_NOT_REVOCABLE } }), expect: { spinner: false, invalidField: false, alert: true } },
    { name: "toast-success", body: page + toastMarkup(en, "maximiliano.bartholomeu.albuquerque@very-long-company-domain.example.com"), expect: none },
    { name: "toast-success-ptBR", body: membersPage("pt-BR") + toastMarkup(messages["pt-BR"], "maria.oliveira@example.com"), expect: none },
  ];
}
