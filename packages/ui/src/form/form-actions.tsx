import * as React from "react"
import { cn } from "cn"

/**
 * Action-row footer for a form: primary action on the right on wide
 * viewports, stacked full-width (primary last, so it lands closest to the
 * thumb) on narrow ones.
 */
function FormActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-actions"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

export { FormActions }
