import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { SignupForm } from "@/components/auth/signup-form";

export default async function SignupPage() {
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect("/");
  }

  return <SignupForm />;
}
