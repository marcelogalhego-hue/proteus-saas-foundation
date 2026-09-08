import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export default async function ForgotPasswordPage() {
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect("/");
  }

  return <ForgotPasswordForm />;
}
