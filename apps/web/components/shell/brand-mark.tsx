// Placeholder brand mark. A consuming product replaces this with its own
// logo/name (docs/design/PROTEUS_DESIGN_SYSTEM.md, Section 15) — the mark
// itself is deliberately plain so it never reads as a finished identity.
export function BrandMark() {
  return (
    <div className="flex items-center gap-2 px-1">
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground"
      >
        P
      </span>
      <span className="text-sm font-semibold tracking-tight">Proteus</span>
    </div>
  );
}
