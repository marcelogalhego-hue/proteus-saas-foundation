import * as React from "react"
import { cn } from "cn"

function FormSection({
  heading,
  description,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "children"> & {
  heading: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <section
      data-slot="form-section"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    >
      <div data-slot="form-section-header" className="flex flex-col gap-1">
        <h2 className="text-sm font-medium text-foreground">{heading}</h2>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div data-slot="form-section-content" className="flex flex-col gap-4">
        {children}
      </div>
    </section>
  )
}

export { FormSection }
