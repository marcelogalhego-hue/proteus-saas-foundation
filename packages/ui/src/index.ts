/**
 * Proteus UI — Foundation UI Ownership & Product Form Composition v1
 * (ADR-025). The single, canonical owner of Proteus's shadcn-generated UI
 * primitives and generic form-composition layer.
 *
 * `apps/web` and any `product/<product-name>/` package consume this package
 * directly and as peers of one another — never through each other
 * (ADR-020). `@proteus/ui` has no runtime dependency on any other
 * `@proteus/*` package, `apps/web`, or `product/**`, and no Next.js
 * routing/navigation/server-action dependency: React + Tailwind (consumed
 * via className, not imported) + shadcn's raw material only.
 */

// shadcn-generated primitives (migrated from apps/web/components/ui/**;
// behavior and styling preserved byte-for-byte).
export {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "./components/ui/alert-dialog.js"
export { Badge, badgeVariants } from "./components/ui/badge.js"
export { Button, buttonVariants } from "./components/ui/button.js"
export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "./components/ui/dropdown-menu.js"
export { Input } from "./components/ui/input.js"
export { Label } from "./components/ui/label.js"
export {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "./components/ui/popover.js"
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select.js"
export { Separator } from "./components/ui/separator.js"
export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
} from "./components/ui/sheet.js"
export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
} from "./components/ui/table.js"
export { Textarea } from "./components/ui/textarea.js"
export { Toggle, toggleVariants } from "./components/ui/toggle.js"
export { ToggleGroup, ToggleGroupItem } from "./components/ui/toggle-group.js"
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/ui/tooltip.js"
// Transient feedback (Design System: toasts mounted once at the root layout).
export { Toaster, Toast, ToastTitle, ToastDescription, ToastClose, ToastViewport } from "./components/ui/toast.js"
export {
  toast,
  dismissToast,
  MAX_TOASTS,
  type ToastInput,
  type ToastItem,
  type ToastVariant,
} from "./components/ui/toast-store.js"

// Generic Foundation form-composition layer (ADR-025). Explicit React
// composition only — no form-builder, no react-hook-form/zod, no date
// picker. Domain grouping, ordering, field semantics, and validation stay
// product-owned.
export { FormContainer, FORM_CONTAINER_WIDTH_CLASSES, type FormContainerWidth } from "./form/form-container.js"
export { FormSection } from "./form/form-section.js"
export { FormGrid } from "./form/form-grid.js"
export { FormFieldGroup, type FormFieldGroupControlProps } from "./form/form-field-group.js"
export { FormActions } from "./form/form-actions.js"

// Instants in the viewer's local time zone. The server cannot know that zone,
// so local display and datetime-local conversion happen in the browser.
export { LocalDateTime, type LocalDateTimeProps } from "./datetime/local-date-time.js"
export {
  toDateTimeLocalInputValue,
  fromDateTimeLocalInputValue,
  formatInstant,
  type InstantInput,
  type InstantFormatOptions,
} from "./datetime/instant.js"
