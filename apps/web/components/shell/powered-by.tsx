import { parseProductThemeConfig } from "@proteus/config";
import { getTranslations } from "next-intl/server";

/**
 * Discreet "Powered by Proteus" footer signature.
 *
 * PRODUCT-OWNER configuration. Visibility and the link target are resolved from
 * `@proteus/config`'s `parseProductThemeConfig` (`PROTEUS_POWERED_BY` /
 * `PROTEUS_POWERED_BY_URL`) — the defaults and parsing live there, in ONE
 * place; no hard-coded URL or flag lives in any component. Enabled by default;
 * a white-label / licensed product turns it off with `PROTEUS_POWERED_BY=false`.
 * Runtime `process.env` read (Server Component) — no rebuild to change it.
 *
 * Deliberately secondary to the product brand: muted, extra-small, centered, a
 * single hairline separator. Renders nothing when disabled.
 */
export async function PoweredBy() {
  const { poweredBy } = parseProductThemeConfig(process.env);
  if (!poweredBy.enabled) return null;
  const t = await getTranslations("poweredBy");

  return (
    <footer className="shrink-0 border-t border-border bg-background px-4 py-2 text-center text-xs text-muted-foreground">
      {t.rich("label", {
        link: (chunks) => (
          <a
            href={poweredBy.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline-offset-2 hover:underline"
          >
            {chunks}
          </a>
        ),
      })}
    </footer>
  );
}
