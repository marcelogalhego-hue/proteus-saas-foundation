"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";

import { SUPPORTED_LOCALES, type Locale } from "@proteus/config";
import { setLocale } from "@/app/actions/locale";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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
        className="h-11 w-auto gap-1.5 border-none bg-transparent px-2 shadow-none hover:bg-muted"
        aria-label={t("label")}
      >
        <Languages aria-hidden="true" className="size-4 text-muted-foreground" />
        <SelectValue />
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
