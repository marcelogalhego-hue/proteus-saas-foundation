"use client";

import { useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { UserPlus } from "lucide-react";

import { createTenantInviteAction } from "@/app/actions/tenant-invites";
import {
  Button,
  FormActions,
  FormContainer,
  FormFieldGroup,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@proteus/ui";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const NO_ROLE = "__none__";

/**
 * Tenant Administration — Members & Invitations (first slice). Creates one
 * tenant invitation via `createTenantInviteAction`, which independently
 * re-checks `proteus.invite.write` server-side — this component only
 * decides whether to render the trigger at all (`canInvite`, computed
 * page-side from a non-throwing `authorize()` check), never the enforcement.
 */
export function InviteMemberSheet({
  roles = [],
}: {
  /**
   * Roles this actor may hand out through an invitation — computed
   * server-side (empty unless the actor holds `proteus.access.assignment.write`),
   * so with none the sheet is exactly the email-only, role-less form. The
   * action re-enforces the permission and Invites re-validates the role.
   */
  roles?: ReadonlyArray<{ id: string; name: string }>;
}) {
  const t = useTranslations("workspace.members");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState<string>(NO_ROLE);
  const [error, setError] = useState<string | null>(null);
  const [undeliveredAcceptUrl, setUndeliveredAcceptUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setEmail("");
      setRoleId(NO_ROLE);
      setError(null);
      setUndeliveredAcceptUrl(null);
      setCopied(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email)) {
      setError(t("inviteForm.errorInvalidEmail"));
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await createTenantInviteAction(email, roleId === NO_ROLE ? null : roleId);
      if (!result.ok) {
        setError(t.has(`inviteForm.errors.${result.reason}`) ? t(`inviteForm.errors.${result.reason}`) : t("inviteForm.errors.generic"));
        return;
      }
      if (!result.emailDelivered) {
        // The invite was created and is valid — only the email failed to
        // send. Router.refresh() so it shows up in "Pending invitations"
        // right away; keep the sheet open so this link isn't lost, since
        // it's the only safe way to hand it to the invitee immediately
        // (retrying from here would just hit the resend cooldown).
        router.refresh();
        setUndeliveredAcceptUrl(result.acceptUrl);
        return;
      }
      handleOpenChange(false);
      router.refresh();
    });
  }

  async function handleCopyLink() {
    if (!undeliveredAcceptUrl) return;
    try {
      await navigator.clipboard.writeText(undeliveredAcceptUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button size="lg">
          <UserPlus aria-hidden="true" className="size-4" />
          {t("inviteForm.trigger")}
        </Button>
      </SheetTrigger>
      <SheetContent>
        {undeliveredAcceptUrl ? (
          <>
            <SheetHeader>
              <SheetTitle>{t("inviteForm.deliveryFailedTitle")}</SheetTitle>
              <SheetDescription>{t("inviteForm.deliveryFailedDescription")}</SheetDescription>
            </SheetHeader>
            <FormContainer width="narrow" className="px-4">
              <div className="flex flex-col gap-4">
                <FormFieldGroup label={t("inviteForm.acceptUrlLabel")}>
                  <Input readOnly value={undeliveredAcceptUrl} onFocus={(e) => e.currentTarget.select()} />
                </FormFieldGroup>
                <SheetFooter className="p-0">
                  <FormActions>
                    <SheetClose asChild>
                      <Button type="button" variant="outline">
                        {t("inviteForm.done")}
                      </Button>
                    </SheetClose>
                    <Button type="button" onClick={handleCopyLink}>
                      {copied ? t("inviteForm.copied") : t("inviteForm.copyLink")}
                    </Button>
                  </FormActions>
                </SheetFooter>
              </div>
            </FormContainer>
          </>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle>{t("inviteForm.title")}</SheetTitle>
              <SheetDescription>{t("inviteForm.description")}</SheetDescription>
            </SheetHeader>
            <FormContainer width="narrow" className="px-4">
              <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                <FormFieldGroup label={t("inviteForm.emailLabel")} error={error ?? undefined}>
                  {(controlProps) => (
                    <Input
                      {...controlProps}
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={isPending}
                      required
                    />
                  )}
                </FormFieldGroup>
                {roles.length > 0 ? (
                  <FormFieldGroup label={t("inviteForm.roleLabel")} description={t("inviteForm.roleDescription")}>
                    {(controlProps) => (
                      <Select value={roleId} onValueChange={setRoleId} disabled={isPending}>
                        <SelectTrigger id={controlProps.id} aria-describedby={controlProps["aria-describedby"]}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_ROLE}>{t("inviteForm.noRole")}</SelectItem>
                          {roles.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                              {role.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </FormFieldGroup>
                ) : null}
                <SheetFooter className="p-0">
                  <FormActions>
                    <SheetClose asChild>
                      <Button type="button" variant="outline" disabled={isPending}>
                        {t("inviteForm.cancel")}
                      </Button>
                    </SheetClose>
                    <Button type="submit" disabled={isPending}>
                      {isPending ? t("inviteForm.submitting") : t("inviteForm.submit")}
                    </Button>
                  </FormActions>
                </SheetFooter>
              </form>
            </FormContainer>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
