"use client"

import * as React from "react"

import { formatInstant, toValidDate, type InstantInput } from "./instant.js"

export type LocalDateTimeProps = Omit<React.ComponentProps<"time">, "dateTime" | "children"> & {
  /** The instant to show: a `Date` or an ISO 8601 string. */
  value: InstantInput
  /**
   * The app's active locale (e.g. from next-intl's `useLocale()` /
   * `getLocale()`). Required, so the server and the browser format the
   * first render identically and hydration never mismatches.
   */
  locale: string
  /** Date only (no time). Default `false`. */
  dateOnly?: boolean
}

/**
 * Renders an instant in the VIEWER's local time zone.
 *
 * The server cannot know the viewer's zone. The first render (server and
 * hydration) is therefore formatted in UTC and labelled "UTC", which is
 * truthful and identical on both sides. After mount, the browser replaces it
 * with the value in its own time zone. Safe to use from Server Components:
 * pass a `Date` or an ISO string.
 */
function LocalDateTime({ value, locale, dateOnly = false, ...props }: LocalDateTimeProps) {
  const date = toValidDate(value)
  const iso = date ? date.toISOString() : ""
  const [text, setText] = React.useState(() =>
    date ? formatInstant(date, { locale, dateOnly, timeZone: "UTC" }) + (dateOnly ? "" : " UTC") : ""
  )

  React.useEffect(() => {
    if (!iso) return
    setText(formatInstant(iso, { locale, dateOnly }))
  }, [iso, locale, dateOnly])

  if (!date) return null
  return (
    // suppressHydrationWarning: server and browser ICU builds can differ in
    // tiny details (e.g. the space before "PM"); the text is replaced after
    // mount anyway.
    <time data-slot="local-date-time" dateTime={iso} suppressHydrationWarning {...props}>
      {text}
    </time>
  )
}

export { LocalDateTime }
