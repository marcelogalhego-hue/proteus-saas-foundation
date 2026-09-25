"use client"

import * as React from "react"
import { cn } from "cn"
import { Toast as ToastPrimitive } from "radix-ui"
import { CircleCheck, XIcon } from "lucide-react"

import {
  dismissToast,
  getServerToasts,
  getToasts,
  subscribeToasts,
  type ToastVariant,
} from "./toast-store.js"

/**
 * Toast primitive on Radix Toast (already part of `radix-ui`; no new
 * dependency). Theme tokens only: popover surface, foreground text for
 * contrast, success icon in the `success` token. Radix provides the live
 * region, pause-on-hover/focus, swipe-to-dismiss and the F8 hotkey.
 */
function ToastViewport({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Viewport>) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className={cn(
        "fixed inset-x-0 bottom-0 z-[100] flex max-h-screen flex-col gap-2 p-4 outline-none sm:inset-x-auto sm:right-0 sm:w-full sm:max-w-sm",
        className
      )}
      {...props}
    />
  )
}

function Toast({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ToastPrimitive.Root> & { variant?: ToastVariant }) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      data-variant={variant}
      className={cn(
        "group/toast pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-lg bg-popover p-3 pr-10 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform data-[swipe=end]:animate-out data-[swipe=end]:fade-out-0 data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x)",
        className
      )}
      {...props}
    />
  )
}

function ToastTitle({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Title>) {
  return <ToastPrimitive.Title data-slot="toast-title" className={cn("font-medium text-foreground", className)} {...props} />
}

function ToastDescription({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Description>) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn("text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  )
}

function ToastClose({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Close>) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      className={cn(
        "absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        className
      )}
      {...props}
    >
      <XIcon aria-hidden="true" className="size-3.5" />
    </ToastPrimitive.Close>
  )
}

/**
 * The one toast outlet. Mount exactly once, in the root layout; call
 * `toast({...})` from client code after an operation has actually
 * succeeded. Labels are props so the host app supplies translations
 * (this package has no i18n dependency).
 */
function Toaster({
  label = "Notification",
  regionLabel = "Notifications",
  closeLabel = "Close",
  duration = 5000,
}: {
  /** Announced before each toast by screen readers (singular). */
  label?: string
  /** Accessible name of the notifications region. */
  regionLabel?: string
  closeLabel?: string
  duration?: number
}) {
  const toasts = React.useSyncExternalStore(subscribeToasts, getToasts, getServerToasts)
  return (
    <ToastPrimitive.Provider label={label} duration={duration} swipeDirection="right">
      {toasts.map((t) => (
        <Toast
          key={t.id}
          open={t.open}
          variant={t.variant}
          onOpenChange={(open) => {
            if (!open) dismissToast(t.id)
          }}
        >
          {t.variant === "success" ? (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          ) : null}
          <div className="flex min-w-0 flex-col gap-0.5">
            <ToastTitle>{t.title}</ToastTitle>
            {t.description ? <ToastDescription>{t.description}</ToastDescription> : null}
          </div>
          <ToastClose aria-label={closeLabel} />
        </Toast>
      ))}
      <ToastViewport label={`${regionLabel} ({hotkey})`} />
    </ToastPrimitive.Provider>
  )
}

export { Toaster, Toast, ToastTitle, ToastDescription, ToastClose, ToastViewport }
