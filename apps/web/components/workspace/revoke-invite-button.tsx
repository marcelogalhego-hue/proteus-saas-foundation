"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2, XCircle } from "lucide-react";

import { revokeTenantInviteAction } from "@/app/actions/tenant-invites";
import { Button } from "@proteus/ui";

/**
 * Revokes one PENDING tenant invitation. `revokeTenantInviteAction`
 * independently re-checks `proteus.invite.write` server-side — this
 * component only decides whether to render the button at all, never the
 * enforcement (see `invite-member-sheet.tsx`'s equivalent note).
 */
export function RevokeInviteButton({ inviteId }: { inviteId: string }) {
  const t = useTranslations("workspace.members");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    if (!window.confirm(t("invites.confirmRevoke"))) return;
    startTransition(async () => {
      const result = await revokeTenantInviteAction(inviteId);
      if (!result.ok) {
        window.alert(
          t.has(`invites.errors.${result.reason}`) ? t(`invites.errors.${result.reason}`) : t("invites.errors.generic"),
        );
        return;
      }
      router.refresh();
    });
  }

  return (
    // Destructive tint (theme token), compact like the other row actions.
    <Button variant="destructive" size="sm" onClick={handleClick} disabled={isPending} aria-busy={isPending || undefined}>
      {isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <XCircle aria-hidden="true" />}
      {isPending ? t("invites.revoking") : t("invites.revoke")}
    </Button>
  );
}
