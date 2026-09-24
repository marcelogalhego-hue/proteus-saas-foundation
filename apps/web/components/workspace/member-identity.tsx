import { memberInitials } from "@/lib/role-badge";
import { cn } from "@/lib/utils";

/**
 * A member's identity: initials avatar + name + email. Same avatar treatment
 * as the shell's user menu (`bg-muted` circle, muted initials). Long values
 * truncate instead of widening the table or the sheet.
 */
export function MemberIdentity({
  name,
  email,
  size = "default",
}: {
  name: string;
  email: string;
  size?: "default" | "lg";
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-muted font-medium text-muted-foreground",
          size === "lg" ? "size-10 text-sm" : "size-8 text-xs",
        )}
      >
        {memberInitials(name, email)}
      </span>
      <div className="flex min-w-0 flex-col">
        <span className={cn("truncate font-medium text-foreground", size === "lg" ? "text-base" : "text-sm")}>{name}</span>
        <span className="truncate text-sm text-muted-foreground">{email}</span>
      </div>
    </div>
  );
}
