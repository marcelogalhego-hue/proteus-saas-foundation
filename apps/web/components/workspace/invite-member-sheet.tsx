"use client";

import { useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, CircleAlert, Copy, Loader2, Send, UserPlus } from "lucide-react";

import { createTenantInviteAction } from "@/app/actions/tenant-invites";
import {
  toast,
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
  // Field-level (email format) vs form-level (server/action) errors are shown
  // separately, so only a genuinely invalid email marks the field invalid.
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [undeliveredAcceptUrl, setUndeliveredAcceptUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setEmail("");
      setRoleId(NO_ROLE);
      setFieldError(null);
      setFormError(null);
      setUndeliveredAcceptUrl(null);
      setCopied(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email)) {
      setFieldError(t("inviteForm.errorInvalidEmail"));
      return;
    }
    setFieldError(null);
    setFormError(null);
    const invitedEmail = email;
    startTransition(async () => {
      const result = await createTenantInviteAction(email, roleId === NO_ROLE ? null : roleId);
      if (!result.ok) {
        setFormError(t.has(`inviteForm.errors.${result.reason}`) ? t(`inviteForm.errors.${result.reason}`) : t("inviteForm.errors.generic"));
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
      // Only here: the invite was created AND its email was delivered. Validation,
      // authorization and delivery failures return earlier and never reach this.
      toast({
        variant: "success",
        title: t("inviteForm.successTitle"),
        description: t("inviteForm.successDescription", { email: invitedEmail }),
      });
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
      {/* Same layout as the other admin sheets: fixed header + footer, scrolling body. */}
      <SheetContent className="gap-0">
        {undeliveredAcceptUrl ? (
          <>
            <SheetHeader className="shrink-0 border-b border-border pr-12">
              <SheetTitle>{t("inviteForm.deliveryFailedTitle")}</SheetTitle>
              <SheetDescription>{t("inviteForm.deliveryFailedDescription")}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <FormContainer width="narrow" className="px-4 py-4">
                <FormFieldGroup label={t("inviteForm.acceptUrlLabel")}>
                  {(controlProps) => (
                    <Input
                      {...controlProps}
                      readOnly
                      value={undeliveredAcceptUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="font-mono text-xs"
                    />
                  )}
                </FormFieldGroup>
              </FormContainer>
            </div>
            <SheetFooter className="mt-0 shrink-0 border-t border-border">
              <FormActions>
                <SheetClose asChild>
                  <Button type="button" variant="outline">
                    {t("inviteForm.done")}
                  </Button>
                </SheetClose>
                <Button type="button" onClick={handleCopyLink}>
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? t("inviteForm.copied") : t("inviteForm.copyLink")}
                </Button>
              </FormActions>
            </SheetFooter>
          </>
        ) : (
          <>
            <SheetHeader className="shrink-0 border-b border-border pr-12">
              <SheetTitle>{t("inviteForm.title")}</SheetTitle>
              <SheetDescription>{t("inviteForm.description")}</SheetDescription>
            </SheetHeader>
            <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <FormContainer width="narrow" className="px-4 py-4">
                  <div className="flex flex-col gap-4">
                    {formError ? (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"
                      >
                        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
                        <span>{formError}</span>
                      </div>
                    ) : null}
                    <FormFieldGroup label={t("inviteForm.emailLabel")} error={fieldError ?? undefined}>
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
                            <SelectTrigger id={controlProps.id} aria-describedby={controlProps["aria-describedby"]} className="w-full">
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
                  </div>
                </FormContainer>
              </div>
              <SheetFooter className="mt-0 shrink-0 border-t border-border">
                <FormActions>
                  <SheetClose asChild>
                    <Button type="button" variant="outline" disabled={isPending}>
                      {t("inviteForm.cancel")}
                    </Button>
                  </SheetClose>
                  <Button type="submit" disabled={isPending} aria-busy={isPending || undefined}>
                    {isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
                    {isPending ? t("inviteForm.submitting") : t("inviteForm.submit")}
                  </Button>
                </FormActions>
              </SheetFooter>
            </form>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
