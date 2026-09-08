import { Info, PlugZap } from "lucide-react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// Placeholder, domain-neutral content only — this Overview screen exists to
// evaluate the Proteus Design System (tokens, presets, shell), not to model
// any real product's data (docs/design/PROTEUS_DESIGN_SYSTEM.md). All
// operator-visible copy is internationalized (docs/I18N.md); the metric
// *values* below stay literal because they are illustrative figures, not UI
// text.

const STATS: Array<{ key: "activeSessions" | "requests24h" | "uptime"; value: string; hint?: boolean }> = [
  { key: "activeSessions", value: "128" },
  { key: "requests24h", value: "4,302" },
  { key: "uptime", value: "99.98%", hint: true },
];

type ActivityStatus = "success" | "warning" | "default";

const ACTIVITY: Array<{
  eventKey: "workspaceCreated" | "memberInvited" | "settingsUpdated" | "backgroundSync";
  actorKey: "system" | "proteusUser";
  status: ActivityStatus;
  statusKey: "completed" | "pending" | "delayed";
  timeKey: "twoMinutesAgo" | "oneHourAgo" | "yesterday" | "twoDaysAgo";
}> = [
  {
    eventKey: "workspaceCreated",
    actorKey: "system",
    status: "success",
    statusKey: "completed",
    timeKey: "twoMinutesAgo",
  },
  {
    eventKey: "memberInvited",
    actorKey: "proteusUser",
    status: "default",
    statusKey: "pending",
    timeKey: "oneHourAgo",
  },
  {
    eventKey: "settingsUpdated",
    actorKey: "proteusUser",
    status: "success",
    statusKey: "completed",
    timeKey: "yesterday",
  },
  {
    eventKey: "backgroundSync",
    actorKey: "system",
    status: "warning",
    statusKey: "delayed",
    timeKey: "twoDaysAgo",
  },
];

function StatusBadge({ status, label }: { status: ActivityStatus; label: string }) {
  if (status === "success") {
    return (
      <Badge className="border-transparent bg-success/15 text-success">
        {label}
      </Badge>
    );
  }
  if (status === "warning") {
    return (
      <Badge className="border-transparent bg-warning/15 text-warning">
        {label}
      </Badge>
    );
  }
  return <Badge variant="secondary">{label}</Badge>;
}

export default async function OverviewPage() {
  // Server-enforced auth (this phase's scope: "is there an authenticated
  // actor or not" — no Tenant/Access yet, see AGENTS.md / this task's ADR
  // notes). Deliberately checked here rather than in Middleware: real
  // session validation needs Prisma, which requires the Node.js runtime,
  // not the Edge runtime Middleware defaults to.
  const actor = await getAuthenticatedActor(await headers());
  if (!actor) {
    redirect("/login");
  }

  const tNav = await getTranslations("navigation");
  const t = await getTranslations("overview");

  return (
    <AppShell
      pageTitle={tNav("overview")}
      user={{
        name: actor.user.name,
        email: actor.user.email,
        emailVerified: actor.user.emailVerified,
      }}
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
        {/* Page header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{t("heading")}</h2>
            <p className="text-sm text-muted-foreground">{t("subheading")}</p>
          </div>
          <Button size="lg">{t("new")}</Button>
        </div>

        {/* Indicators */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {STATS.map((stat) => {
            const label = t(`stats.${stat.key}`);
            return (
              <div
                key={stat.key}
                className="rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-center gap-1.5">
                  <p className="text-sm text-muted-foreground">{label}</p>
                  {stat.hint ? (
                    <Tooltip>
                      <TooltipTrigger aria-label={t("stats.aboutAria", { label })}>
                        <Info className="size-3.5 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent>{t("stats.uptimeHint")}</TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>
                <p className="mt-1 text-2xl font-semibold tracking-tight">
                  {stat.value}
                </p>
              </div>
            );
          })}
        </div>

        {/* Recent activity */}
        <div className="rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-medium">{t("activity.title")}</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("activity.columnEvent")}</TableHead>
                <TableHead>{t("activity.columnActor")}</TableHead>
                <TableHead>{t("activity.columnStatus")}</TableHead>
                <TableHead className="text-right">{t("activity.columnTime")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ACTIVITY.map((row) => (
                <TableRow key={row.eventKey}>
                  <TableCell className="font-medium">
                    {t(`activity.events.${row.eventKey}`)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {t(`activity.actors.${row.actorKey}`)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      status={row.status}
                      label={t(`activity.status.${row.statusKey}`)}
                    />
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {t(`activity.time.${row.timeKey}`)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Secondary / empty state */}
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-10 text-center">
          <PlugZap aria-hidden="true" className="size-6 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium">{t("integrations.emptyTitle")}</p>
            <p className="text-sm text-muted-foreground">{t("integrations.emptyBody")}</p>
          </div>
          <Button variant="outline" size="lg">
            {t("integrations.connect")}
          </Button>
        </div>

        {/* Small form */}
        <div className="rounded-lg border border-border bg-card p-4">
          <h3 className="text-sm font-medium">{t("renameWorkspace.title")}</h3>
          <form className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="workspace-name">{t("renameWorkspace.nameLabel")}</Label>
              <Input id="workspace-name" defaultValue={t("renameWorkspace.defaultName")} />
            </div>
            <Button type="submit" size="lg">
              {t("renameWorkspace.save")}
            </Button>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
