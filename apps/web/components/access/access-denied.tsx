import { ShieldX } from "lucide-react";
import { getTranslations } from "next-intl/server";

/**
 * Foundation "access denied" state for a protected page, rendered when
 * `requirePagePermission` (`lib/permissions.ts`) returns `allowed: false`.
 * Generic by design — it never reveals which permission was missing.
 *
 * First slice: rendered inside a normal page response —
 * HTTP 200, not 403. Proper 403 semantics are a follow-up.
 */
export async function AccessDenied() {
  const t = await getTranslations("accessDenied");
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ShieldX className="size-6" />
      </span>
      <h2 className="text-lg font-semibold tracking-tight">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
    </div>
  );
}
