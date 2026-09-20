/**
 * Public DTO contracts for `@proteus/invites` (ADR-015 §31). None of these ever
 * carries `tokenHash` or the raw token.
 */

export type TenantInviteStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "REVOKED";

/** The admin-facing view of a `TenantInvite`. */
export interface TenantInviteView {
  readonly id: string;
  readonly tenantId: string;
  /** Normalized recipient address (authoritative). */
  readonly email: string;
  /** Address as the inviter typed it — display only. */
  readonly emailOriginal: string;
  readonly status: TenantInviteStatus;
  /** Derived: `status === "PENDING" && expiresAt <= now`. Not a persisted state. */
  readonly isExpired: boolean;
  readonly roleId: string | null;
  readonly roleKey: string | null;
  readonly expiresAt: Date;
  readonly invitedByUserId: string;
  readonly acceptedByUserId: string | null;
  readonly acceptedAt: Date | null;
  readonly declinedAt: Date | null;
  readonly revokedByUserId: string | null;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface CreateInviteInput {
  /** Any reasonable address form — it is normalized before storage/matching. */
  readonly email: string;
  /** Optional single initial role. Must NOT be OWNER / system / grantsAll. */
  readonly roleId?: string | null;
}

export interface InviteListFilter {
  readonly status?: TenantInviteStatus;
  /** Only live invites: `status === "PENDING" && expiresAt > now`. */
  readonly activeOnly?: boolean;
}

export interface InviteListPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface InviteListResult {
  readonly invites: TenantInviteView[];
  readonly nextCursor: string | null;
}

export interface CreatedInvite {
  readonly invite: TenantInviteView;
  /**
   * The tenant's display name (`Tenant.name`) — what invite email copy should
   * say instead of the slug. Read from the tenant row, not `TenantContext`.
   */
  readonly tenantName: string;
  /**
   * The raw invite token — returned ONCE, in memory. It is never stored, never
   * logged, never audited. The caller puts it in the acceptance link
   * (`/invite/<rawToken>`) and must not log it.
   */
  readonly rawToken: string;
}

/** Public acceptance-page data — minimal, never reveals account existence. */
export type ResolvedInvite =
  | { readonly usable: false }
  | {
      readonly usable: true;
      readonly tenantName: string;
      readonly tenantSlug: string;
      /** The invited address, so the page can say "sign in as this address". */
      readonly invitedEmail: string;
      readonly roleName: string | null;
      readonly expiresAt: Date;
    };

export interface InviteAcceptance {
  readonly tenantId: string;
  readonly roleId: string | null;
  readonly membershipCreated: boolean;
  readonly membershipReactivated: boolean;
  readonly membershipAlreadyActive: boolean;
}

/** Generic invite email content — the app renders + sends it (ADR-015 §24). */
export interface InviteEmailContent {
  readonly subject: string;
  readonly heading: string;
  readonly intro: string;
  readonly actionLabel: string;
  readonly actionUrl: string;
  readonly expiryNote: string;
  readonly ignoreNote: string;
}
