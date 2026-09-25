/**
 * The single transient-feedback queue behind `<Toaster />` (Design System:
 * toasts are "transient, non-blocking confirmations, always mounted once at
 * the root layout — never per-page"). Import-free and framework-neutral:
 * `toast()` is called from client event handlers after an operation has
 * actually succeeded; `<Toaster />` subscribes via `useSyncExternalStore`.
 *
 * Client-side state only. The server snapshot is always empty, and
 * `toast()` must not be called during server rendering.
 */
export type ToastVariant = "default" | "success"

export interface ToastInput {
  title: string
  description?: string
  variant?: ToastVariant
}

export interface ToastItem extends ToastInput {
  readonly id: number
  readonly open: boolean
}

/** Oldest toasts beyond this are dropped so a burst never stacks up. */
export const MAX_TOASTS = 3
/** Time for the close animation before a dismissed toast is removed. */
export const TOAST_REMOVE_DELAY_MS = 300

type Listener = () => void

let items: readonly ToastItem[] = []
let nextId = 1
const listeners = new Set<Listener>()
const EMPTY: readonly ToastItem[] = []

function emit() {
  for (const listener of listeners) listener()
}

/** Queue a toast; returns its id. */
export function toast(input: ToastInput): number {
  const id = nextId++
  items = [...items, { ...input, id, open: true }].slice(-MAX_TOASTS)
  emit()
  return id
}

/** Close a toast (animates out), then remove it. Unknown/closed ids are a no-op. */
export function dismissToast(id: number): void {
  if (!items.some((t) => t.id === id && t.open)) return
  items = items.map((t) => (t.id === id ? { ...t, open: false } : t))
  emit()
  setTimeout(() => {
    items = items.filter((t) => t.id !== id)
    emit()
  }, TOAST_REMOVE_DELAY_MS)
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getToasts(): readonly ToastItem[] {
  return items
}

export function getServerToasts(): readonly ToastItem[] {
  return EMPTY
}
