import { ResetPasswordForm } from "@/components/auth/reset-password-form";

/**
 * Deliberately no auth-state redirect here (unlike /login, /signup,
 * /forgot-password): resetting a password is orthogonal to whatever
 * session this browser currently holds, and Better Auth's own callback
 * (GET /api/auth/reset-password/:token) is what lands the user here in the
 * first place — see packages/auth/AGENTS.md and ARCHITECTURE.md.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  return <ResetPasswordForm token={token} hasError={Boolean(error)} />;
}
