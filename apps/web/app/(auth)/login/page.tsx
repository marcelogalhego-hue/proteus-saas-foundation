import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor, getEnabledAuthProviders } from "@proteus/auth/server";
import { LoginForm } from "@/components/auth/login-form";
import { postAuthDestination, safeReturnTo } from "@/lib/return-to";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string; returnTo?: string; email?: string }>;
}) {
  const { reset, returnTo: rawReturnTo, email } = await searchParams;
  const returnTo = safeReturnTo(rawReturnTo);
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect(postAuthDestination(returnTo));
  }

  const providers = getEnabledAuthProviders();
  return (
    <LoginForm
      passwordResetSuccess={reset === "success"}
      providers={providers}
      returnTo={returnTo}
      defaultEmail={email}
    />
  );
}
