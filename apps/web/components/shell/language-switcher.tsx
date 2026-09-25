"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";

import { SUPPORTED_LOCALES, type Locale } from "@proteus/config";
import { setLocale } from "@/app/actions/locale";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@proteus/ui";

/**
 * Small, unobtrusive language selector (Design System — no new visual
 * language, reuses the same `Select` primitive `AppearanceSelector` uses).
 * Locale is independent from Product Theme/Color Mode (docs/I18N.md) —
 * this never touches either.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations("language");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleChange(next: string) {
    startTransition(async () => {
      await setLocale(next as Locale);
      router.refresh();
    });
  }

  return (
    <Select value={locale} onValueChange={handleChange} disabled={isPending}>
      <SelectTrigger
        className="w-auto gap-1.5 rounded-lg border-none bg-transparent px-2.5 text-muted-foreground shadow-none! hover:bg-muted hover:text-foreground data-[size=default]:h-11 data-[state=open]:bg-muted md:data-[size=default]:h-9 dark:bg-transparent dark:hover:bg-muted"
        aria-label={t("label")}
      >
        {/* Height via the primitive's own data-[size] variant (a plain h-* would lose to it); shadow-none! beats
            globals.css's unlayered form-control shadow, which suits inputs but not a quiet top-bar control. */}
        <Languages aria-hidden="true" className="size-4" />
        {/* Icon-only on phones (the trigger keeps its "Language" label); the value shows from sm up. */}
        <SelectValue className="max-sm:sr-only" />
      </SelectTrigger>
      <SelectContent align="end">
        {SUPPORTED_LOCALES.map((value) => (
          <SelectItem key={value} value={value}>
            {t(value)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
