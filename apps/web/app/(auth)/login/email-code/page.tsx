import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { EmailCodeForm } from "@/components/auth/email-code-form";

export default async function EmailCodeLoginPage() {
  const actor = await getAuthenticatedActor(await headers());
  if (actor) {
    redirect("/");
  }

  return <EmailCodeForm />;
}
