import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { TwoFactorChallengeForm } from "@/components/auth/two-factor-challenge-form";

export default async function TwoFactorPage() {
  // A fully authenticated actor has nothing left to challenge.
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect("/");
  }

  return <TwoFactorChallengeForm />;
}
