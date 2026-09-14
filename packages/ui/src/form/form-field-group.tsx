"use client"

import * as React from "react"
import { cn } from "cn"

import { Label } from "../components/ui/label.js"

/**
 * The accessible-association props a `FormFieldGroup`'s control needs —
 * spread onto the actual input/select/textarea so the label, description,
 * and error stay wired to it without this package assuming a particular
 * control implementation or validation library.
 */
export interface FormFieldGroupControlProps {
  id: string
  "aria-describedby": string | undefined
  "aria-invalid": boolean | undefined
}

interface FormFieldGroupProps {
  label: React.ReactNode
  description?: React.ReactNode
  error?: React.ReactNode
  htmlFor?: string
  className?: string
  children: React.ReactNode | ((controlProps: FormFieldGroupControlProps) => React.ReactNode)
}

/**
 * Deliberately named `FormFieldGroup`, not `FormField` — shadcn's own
 * (not-yet-generated) `form.tsx` reserves `FormField` for its
 * react-hook-form-bound context component (ADR-025). This wrapper makes no
 * assumption about a validation library: `children` may be a plain node, or
 * a render function receiving the id/aria-* props to spread onto the
 * control.
 */
function FormFieldGroup({
  label,
  description,
  error,
  htmlFor,
  className,
  children,
}: FormFieldGroupProps) {
  const generatedId = React.useId()
  const id = htmlFor ?? generatedId
  const descriptionId = description ? `${id}-description` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined

  return (
    <div data-slot="form-field-group" className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {typeof children === "function"
        ? children({
            id,
            "aria-describedby": describedBy,
            "aria-invalid": error ? true : undefined,
          })
        : children}
      {description ? (
        <p
          id={descriptionId}
          data-slot="form-field-group-description"
          className="text-sm text-muted-foreground"
        >
          {description}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          data-slot="form-field-group-error"
          className="text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}

export { FormFieldGroup }
