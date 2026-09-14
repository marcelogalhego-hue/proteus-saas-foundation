import * as React from "react"
import { cn } from "cn"

/**
 * Responsive field grid: a single column on narrow viewports, two columns
 * from `sm:` up. A field that should span the full width at any breakpoint
 * takes `className="sm:col-span-2"` (or similar) — column span stays the
 * caller's decision, not a prop this wrapper invents.
 */
function FormGrid({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-grid"
      className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", className)}
      {...props}
    />
  )
}

export { FormGrid }
