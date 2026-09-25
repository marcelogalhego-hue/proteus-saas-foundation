"use client";

import { useState, useTransition } from "react";
import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleAlert, Loader2, XCircle } from "lucide-react";

import { revokeTenantInviteAction } from "@/app/actions/tenant-invites";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  toast,
} from "@proteus/ui";

/**
 * Revokes one PENDING tenant invitation. `revokeTenantInviteAction`
 * independently re-checks `proteus.invite.write` server-side — this
 * component only decides whether to render the button at all, never the
 * enforcement (see `invite-member-sheet.tsx`'s equivalent note).
 *
 * Confirmation uses the canonical `AlertDialog`: Cancel / Escape / outside
 * click close it WITHOUT acting. Confirm keeps the dialog open until the
 * server answers — success closes it, refreshes the list and shows a toast;
 * a failure stays in the dialog as an inline error (never a success toast).
 */
export function RevokeInviteButton({ inviteId, email }: { inviteId: string; email: string }) {
  const t = useTranslations("workspace.members");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return; // no dismissing mid-request
    setOpen(next);
    if (!next) setError(null);
  }

  function handleConfirm(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault(); // keep the dialog open until the server confirms
    setError(null);
    startTransition(async () => {
      const result = await revokeTenantInviteAction(inviteId);
      if (!result.ok) {
        setError(t.has(`invites.errors.${result.reason}`) ? t(`invites.errors.${result.reason}`) : t("invites.errors.generic"));
        return;
      }
      setOpen(false);
      router.refresh();
      toast({
        variant: "success",
        title: t("invites.revokedTitle"),
        description: t("invites.revokedDescription", { email }),
      });
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        {/* Destructive tint (theme token), compact like the other row actions. */}
        <Button variant="destructive" size="sm">
          <XCircle aria-hidden="true" />
          {t("invites.revoke")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("invites.confirmRevokeTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("invites.confirmRevokeDescription", { email })}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
            <span>{error}</span>
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{t("invites.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={handleConfirm}
            disabled={isPending}
            aria-busy={isPending || undefined}
          >
            {isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <XCircle aria-hidden="true" />}
            {isPending ? t("invites.revoking") : t("invites.confirmRevokeAction")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
