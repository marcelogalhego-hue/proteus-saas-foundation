/**
 * Instant ↔ viewer-local helpers. Import-free (no React), so they run in any
 * environment and are unit-testable in plain Node.
 *
 * An *instant* is an absolute point in time, stored and transported as an ISO
 * 8601 UTC string (or a `Date`). The *viewer's local time* is the time zone
 * of the environment the code runs in: in the browser, the operator's own.
 * The server cannot know that zone, so these conversions belong on the
 * client.
 */

export type InstantInput = Date | string | number

/** Parses an instant; `null` when absent or not a valid date. */
export function toValidDate(instant: InstantInput | null | undefined): Date | null {
  if (instant === null || instant === undefined || instant === "") return null
  const date = instant instanceof Date ? new Date(instant.getTime()) : new Date(instant)
  return Number.isNaN(date.getTime()) ? null : date
}

const pad = (n: number) => String(n).padStart(2, "0")

/**
 * Instant → the value an `<input type="datetime-local">` expects
 * (`YYYY-MM-DDTHH:mm`), in the viewer's local time zone. Empty string when
 * the instant is absent or invalid, which is an empty input.
 */
export function toDateTimeLocalInputValue(instant: InstantInput | null | undefined): string {
  const date = toValidDate(instant)
  if (!date) return ""
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * An `<input type="datetime-local">` value, read as the viewer's local time →
 * an ISO 8601 UTC instant. `null` when the value is empty or not a valid
 * local date-time, so the caller decides how to report it.
 */
export function fromDateTimeLocalInputValue(value: string | null | undefined): string | null {
  const text = (value ?? "").trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(text)) return null
  // A date-time string without an offset is parsed as LOCAL time by the spec.
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export type InstantFormatOptions = {
  /** BCP 47 locale, normally the app's active locale. */
  locale: string
  /** Date only (no time). Default `false`. */
  dateOnly?: boolean
  /** IANA time zone. Omit for the runtime's own zone (the viewer's, in a browser). */
  timeZone?: string
}

/** Formats an instant with the medium date (and short time) style. */
export function formatInstant(instant: InstantInput, { locale, dateOnly = false, timeZone }: InstantFormatOptions): string {
  const date = toValidDate(instant)
  if (!date) return ""
  const options: Intl.DateTimeFormatOptions = dateOnly
    ? { dateStyle: "medium" }
    : { dateStyle: "medium", timeStyle: "short" }
  return new Intl.DateTimeFormat(locale, timeZone ? { ...options, timeZone } : options).format(date)
}
