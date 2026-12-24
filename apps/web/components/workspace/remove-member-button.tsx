"use client";

import { useState, useTransition } from "react";
import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleAlert, Loader2, UserMinus } from "lucide-react";

import { removeMemberAction } from "@/app/actions/tenant-members";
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
 * Removes one member from the current workspace (ADR-035 — Member Removal
 * v1). `removeMemberAction` independently re-checks
 * `proteus.access.assignment.write` and the OWNER / self-removal protections
 * server-side — this component only decides whether to render the button at
 * all, never the enforcement.
 *
 * Same confirmation pattern as `revoke-invite-button.tsx`: Cancel / Escape /
 * outside click close the dialog WITHOUT acting; Confirm keeps it open until
 * the server answers; a failure stays in the dialog as an inline error.
 */
export function RemoveMemberButton({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations("workspace.members.removeMember");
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
      const result = await removeMemberAction(userId);
      if (!result.ok) {
        setError(t.has(`errors.${result.reason}`) ? t(`errors.${result.reason}`) : t("errors.generic"));
        return;
      }
      setOpen(false);
      router.refresh();
      toast({
        variant: "success",
        title: t("removedTitle"),
        description: t("removedDescription", { name }),
      });
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm" aria-label={t("triggerLabel", { name })}>
          <UserMinus aria-hidden="true" />
          {t("trigger")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("confirmDescription", { name })}</AlertDialogDescription>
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
          <AlertDialogCancel disabled={isPending}>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={handleConfirm}
            disabled={isPending}
            aria-busy={isPending || undefined}
          >
            {isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <UserMinus aria-hidden="true" />}
            {isPending ? t("removing") : t("confirmAction")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
