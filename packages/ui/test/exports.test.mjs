// Barrel-export smoke test (ADR-025) — every migrated shadcn primitive and
// every new form-composition component must be reachable from the single
// public entrypoint, so there is exactly one owner and no consumer needs a
// deep import.

import test from "node:test";
import assert from "node:assert/strict";
import * as UI from "../dist/index.js";

const EXPECTED_EXPORTS = [
  // shadcn primitives
  "AlertDialog",
  "AlertDialogTrigger",
  "AlertDialogPortal",
  "AlertDialogOverlay",
  "AlertDialogContent",
  "AlertDialogHeader",
  "AlertDialogFooter",
  "AlertDialogTitle",
  "AlertDialogDescription",
  "AlertDialogAction",
  "AlertDialogCancel",
  "Badge",
  "badgeVariants",
  "Button",
  "buttonVariants",
  "DropdownMenu",
  "DropdownMenuPortal",
  "DropdownMenuTrigger",
  "DropdownMenuContent",
  "DropdownMenuGroup",
  "DropdownMenuLabel",
  "DropdownMenuItem",
  "DropdownMenuCheckboxItem",
  "DropdownMenuRadioGroup",
  "DropdownMenuRadioItem",
  "DropdownMenuSeparator",
  "DropdownMenuShortcut",
  "DropdownMenuSub",
  "DropdownMenuSubTrigger",
  "DropdownMenuSubContent",
  "Input",
  "Label",
  "Popover",
  "PopoverAnchor",
  "PopoverContent",
  "PopoverDescription",
  "PopoverHeader",
  "PopoverTitle",
  "PopoverTrigger",
  "Select",
  "SelectContent",
  "SelectGroup",
  "SelectItem",
  "SelectLabel",
  "SelectScrollDownButton",
  "SelectScrollUpButton",
  "SelectSeparator",
  "SelectTrigger",
  "SelectValue",
  "Separator",
  "Sheet",
  "SheetTrigger",
  "SheetClose",
  "SheetContent",
  "SheetHeader",
  "SheetFooter",
  "SheetTitle",
  "SheetDescription",
  "Table",
  "TableHeader",
  "TableBody",
  "TableFooter",
  "TableHead",
  "TableRow",
  "TableCell",
  "TableCaption",
  "Textarea",
  "Toggle",
  "toggleVariants",
  "ToggleGroup",
  "ToggleGroupItem",
  "Tooltip",
  "TooltipContent",
  "TooltipProvider",
  "TooltipTrigger",
  // transient feedback (toast)
  "Toaster",
  "Toast",
  "ToastTitle",
  "ToastDescription",
  "ToastClose",
  "ToastViewport",
  "toast",
  "dismissToast",
  "MAX_TOASTS",
  // instants in the viewer's time zone
  "LocalDateTime",
  "toDateTimeLocalInputValue",
  "fromDateTimeLocalInputValue",
  "formatInstant",
  // form-composition layer
  "FormContainer",
  "FORM_CONTAINER_WIDTH_CLASSES",
  "FormSection",
  "FormGrid",
  "FormFieldGroup",
  "FormActions",
];

test("@proteus/ui exports every migrated primitive and every form-composition component", () => {
  for (const name of EXPECTED_EXPORTS) {
    assert.ok(name in UI, `expected @proteus/ui to export ${name}`);
    assert.notStrictEqual(UI[name], undefined, `expected @proteus/ui's ${name} export to not be undefined`);
  }
});

test("@proteus/ui does not export a FormField (reserved for shadcn's own react-hook-form-bound component)", () => {
  assert.ok(!("FormField" in UI), "the field wrapper must be named FormFieldGroup, never FormField");
});
