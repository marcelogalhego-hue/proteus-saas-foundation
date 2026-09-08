import { createAuthClient } from "better-auth/react";
import { twoFactorClient, emailOTPClient } from "better-auth/client/plugins";

/**
 * Browser-safe Better Auth client (ADR-004). No secret, no Prisma, no
 * server import reaches this file or anything it imports — `next lint`'s
 * bundler would fail the build if it did, since `server-only` (used by
 * every file under `../server`) throws when pulled into a client bundle.
 *
 * `baseURL` is left unset: Better Auth's client defaults to same-origin,
 * which is correct for `apps/web` calling its own `/api/auth/*` routes.
 *
 * `twoFactorClient()` is required here (not just a nicety): without it,
 * `signIn.email()`'s own inferred return type has no `twoFactorRedirect`
 * branch, and `authClient.twoFactor.*` doesn't exist at all — the plugin is
 * what makes the two-factor endpoints reachable with real types instead of
 * the untyped path-proxy the password-reset/verification calls below need.
 * No `twoFactorPage`/`onTwoFactorRedirect` option is set: the login-form
 * reads `data.twoFactorRedirect` itself and routes with `next/navigation`,
 * rather than the plugin doing a hard `window.location` navigation that
 * would fight Next.js's own router.
 */
const authClient = createAuthClient({
  plugins: [twoFactorClient(), emailOTPClient()],
});

/** Proteus-named re-export — consumers import from `@proteus/auth/client`, never `better-auth/react` directly. */
export const useAuthSession = authClient.useSession;
export const { signIn, signOut } = authClient;

/**
 * OAuth (`signIn.social`) and Email OTP sign-in (`signIn.emailOtp`) both kept
 * their own real inferred types after adding `emailOTPClient()` — unlike
 * `signUp` above, nesting under `signIn` rather than being its own top-level
 * destructured export apparently keeps them nameable. Re-exported under
 * Proteus-owned names/signatures rather than as raw `signIn.*` so `apps/web`
 * never has to know Better Auth calls this "social" or reach for the same
 * `provider` union every other social provider Better Auth ships shows up
 * in (see the restricted union below — only Google and Microsoft are wired
 * in `auth.ts`).
 */
export type OAuthProvider = "google" | "microsoft";

export function signInWithOAuth(provider: OAuthProvider, options?: { callbackURL?: string }) {
  return signIn.social({ provider, callbackURL: options?.callbackURL });
}

export const signInWithEmailOtp = signIn.emailOtp;

/**
 * Shared minimal shapes for every hand-typed call below. Adding the
 * two-factor plugin pushed several of `authClient`'s own destructured
 * exports (starting with `signUp`) into the same TS2742 "cannot be named"
 * territory `packages/auth/AGENTS.md` documents for the server-side `auth`
 * export — this time the unnameable reference is inside `better-auth`'s own
 * un-exported `dist/client/path-to-object.mjs`, not a phantom dependency,
 * so adding a direct dependency can't fix it here. Hand-typing the affected
 * exports (as was already done for password-reset/verification below) is
 * the fix — small, explicit, Proteus-owned shapes, and a side benefit under
 * ADR-004: apps/web sees plain Proteus interfaces, never Better Auth's own
 * inferred types.
 */
interface AuthErrorShape {
  code?: string;
  message?: string;
}
interface AuthClientResult<T> {
  data: T | null;
  error: AuthErrorShape | null;
}

interface AuthUserShape {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SignUpEmailInput {
  name: string;
  email: string;
  password: string;
  image?: string;
  callbackURL?: string;
}
interface SignUpEmailOutput {
  /** `null` when the flow doesn't auto-sign-in (not this config's case, but the API allows it). */
  token: string | null;
  user: AuthUserShape;
}

interface TwoFactorRedirectOutput {
  twoFactorRedirect: true;
  twoFactorMethods: string[];
}
interface TwoFactorVerifyOutput {
  token: string;
  user: AuthUserShape & { twoFactorEnabled: boolean };
}

interface EnableTwoFactorInput {
  /** Required unless the (unused here) passwordless mode is configured — see auth.ts. */
  password: string;
  issuer?: string;
}
interface EnableTwoFactorOutput {
  method: "totp";
  totpURI: string;
  backupCodes: string[];
}

interface DisableTwoFactorInput {
  password: string;
}
interface DisableTwoFactorOutput {
  status: boolean;
}

interface VerifyTwoFactorTotpInput {
  code: string;
  trustDevice?: boolean;
}

interface VerifyTwoFactorBackupCodeInput {
  code: string;
  trustDevice?: boolean;
}

interface GenerateTwoFactorBackupCodesInput {
  password: string;
}
interface GenerateTwoFactorBackupCodesOutput {
  status: boolean;
  backupCodes: string[];
}

interface RequestPasswordResetInput {
  email: string;
  /** App path Better Auth redirects the browser to after the emailed link is clicked (see /reset-password). */
  redirectTo?: string;
}
interface RequestPasswordResetOutput {
  status: boolean;
  message: string;
}

interface ResetPasswordInput {
  newPassword: string;
  token: string;
}
interface ResetPasswordOutput {
  status: boolean;
}

interface SendVerificationEmailInput {
  email: string;
  /** App path Better Auth redirects the browser to after the emailed link is clicked (see /verify-email). */
  callbackURL?: string;
}
interface SendVerificationEmailOutput {
  status: boolean;
}

interface SendEmailOtpInput {
  email: string;
  /**
   * Proteus only ever sends `"sign-in"` — the other three types the plugin
   * supports (email-verification/forget-password/change-email via OTP) are
   * out of scope (link-based verification/reset already cover those). The
   * literal type keeps a caller from silently wiring one of those in.
   */
  type: "sign-in";
}
interface SendEmailOtpOutput {
  success: boolean;
}

interface ExtendedAuthClient {
  signUp: {
    email: (input: SignUpEmailInput) => Promise<AuthClientResult<SignUpEmailOutput>>;
  };
  requestPasswordReset: (
    input: RequestPasswordResetInput,
  ) => Promise<AuthClientResult<RequestPasswordResetOutput>>;
  resetPassword: (input: ResetPasswordInput) => Promise<AuthClientResult<ResetPasswordOutput>>;
  sendVerificationEmail: (
    input: SendVerificationEmailInput,
  ) => Promise<AuthClientResult<SendVerificationEmailOutput>>;
  emailOtp: {
    sendVerificationOtp: (
      input: SendEmailOtpInput,
    ) => Promise<AuthClientResult<SendEmailOtpOutput>>;
  };
  twoFactor: {
    enable: (input: EnableTwoFactorInput) => Promise<AuthClientResult<EnableTwoFactorOutput>>;
    disable: (input: DisableTwoFactorInput) => Promise<AuthClientResult<DisableTwoFactorOutput>>;
    verifyTotp: (
      input: VerifyTwoFactorTotpInput,
    ) => Promise<AuthClientResult<TwoFactorVerifyOutput>>;
    verifyBackupCode: (
      input: VerifyTwoFactorBackupCodeInput,
    ) => Promise<AuthClientResult<TwoFactorVerifyOutput>>;
    generateBackupCodes: (
      input: GenerateTwoFactorBackupCodesInput,
    ) => Promise<AuthClientResult<GenerateTwoFactorBackupCodesOutput>>;
  };
}

const extendedClient = authClient as unknown as ExtendedAuthClient;

export const signUp = extendedClient.signUp;
export const requestPasswordReset = extendedClient.requestPasswordReset;
export const resetPassword = extendedClient.resetPassword;
export const sendVerificationEmail = extendedClient.sendVerificationEmail;
export const sendEmailOtp = extendedClient.emailOtp.sendVerificationOtp;

export const enableTwoFactor = extendedClient.twoFactor.enable;
export const disableTwoFactor = extendedClient.twoFactor.disable;
export const verifyTwoFactorTotp = extendedClient.twoFactor.verifyTotp;
export const verifyTwoFactorBackupCode = extendedClient.twoFactor.verifyBackupCode;
export const generateTwoFactorBackupCodes = extendedClient.twoFactor.generateBackupCodes;

/**
 * `signIn.email()` keeps its real inferred type (still nameable after
 * adding the plugin) so its normal `{token, user}` success shape stays
 * fully typed — but the two-factor hook (`packages/auth/AGENTS.md`) makes
 * it return `{twoFactorRedirect: true, twoFactorMethods}` instead whenever
 * the account has 2FA enabled, which that inferred type doesn't include.
 * `signIn.email()`'s raw result must be passed through this before reading
 * `data` if the caller needs to branch on that — see login-form.tsx.
 */
export function isTwoFactorRedirect(data: unknown): data is TwoFactorRedirectOutput {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
  );
}
