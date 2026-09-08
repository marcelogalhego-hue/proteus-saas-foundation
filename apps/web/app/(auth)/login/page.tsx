import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor, getEnabledAuthProviders } from "@proteus/auth/server";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string }>;
}) {
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect("/");
  }

  const { reset } = await searchParams;
  const providers = getEnabledAuthProviders();
  return <LoginForm passwordResetSuccess={reset === "success"} providers={providers} />;
}
