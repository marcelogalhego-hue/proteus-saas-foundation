import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { postAuthDestination, safeReturnTo } from "@/lib/return-to";

export default async function EmailCodeLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; email?: string }>;
}) {
  const { returnTo: rawReturnTo, email } = await searchParams;
  const returnTo = safeReturnTo(rawReturnTo);
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect(postAuthDestination(returnTo));
  }

  return <EmailCodeForm returnTo={returnTo} defaultEmail={email} />;
}
