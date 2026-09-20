import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { TwoFactorChallengeForm } from "@/components/auth/two-factor-challenge-form";
import { postAuthDestination, safeReturnTo } from "@/lib/return-to";

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  // A fully authenticated actor has nothing left to challenge.
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect(postAuthDestination(returnTo));
  }

  return <TwoFactorChallengeForm returnTo={returnTo} />;
}
