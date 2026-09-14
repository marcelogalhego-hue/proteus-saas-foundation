import * as React from "react"
import { cn } from "cn"

/**
 * Foundation-defined width scale (ADR-025) — matches the three max-widths
 * already in real use across the application (`max-w-sm` / `max-w-2xl` /
 * `max-w-5xl`) instead of forcing one universal form width.
 */
export type FormContainerWidth = "narrow" | "standard" | "wide"

export const FORM_CONTAINER_WIDTH_CLASSES: Record<FormContainerWidth, string> = {
  narrow: "max-w-sm",
  standard: "max-w-2xl",
  wide: "max-w-5xl",
}

function FormContainer({
  width = "standard",
  className,
  ...props
}: React.ComponentProps<"div"> & { width?: FormContainerWidth }) {
  return (
    <div
      data-slot="form-container"
      data-width={width}
      className={cn(
        "mx-auto w-full px-4 sm:px-6",
        FORM_CONTAINER_WIDTH_CLASSES[width],
        className
      )}
      {...props}
    />
  )
}

export { FormContainer }
