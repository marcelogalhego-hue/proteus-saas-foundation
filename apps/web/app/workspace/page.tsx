import { redirect } from "next/navigation";

/**
 * `/workspace` is the Tenant/Workspace Administration section's landing
 * point — currently a single page (Members & Invitations). Redirects rather
 * than duplicating that page at two URLs; a future sibling (roles,
 * settings) makes this a real section index instead.
 */
export default function WorkspaceIndexPage() {
  redirect("/workspace/members");
}
