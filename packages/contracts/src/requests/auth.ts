import * as Schema from 'effect/Schema';
import { PasskeyAssertion } from '../auth/passkeys';
import { Email, optionalNullable, PersonName } from '../common/requests';
import type { Wire } from '../common/wire';

export const RegisterBody = Schema.Struct({
  email: Email,
  password: Schema.String.check(Schema.isMinLength(8)),
  name: PersonName,
  company: optionalNullable(Schema.String),
  invitationToken: optionalNullable(Schema.String),
});
export type RegisterBody = Wire<typeof RegisterBody>;

export const LoginBody = Schema.Struct({
  email: Email,
  password: Schema.String,
  /** TOTP code or recovery code, required only when the account has 2FA enabled. */
  twoFactorCode: optionalNullable(Schema.String),
  /** A passkey answering the second-factor challenge the first login attempt returned. */
  twoFactorPasskey: optionalNullable(PasskeyAssertion),
  /** False signs in until the browser closes; absent keeps the long session. */
  rememberMe: optionalNullable(Schema.Boolean),
});
export type LoginBody = Wire<typeof LoginBody>;

export const TwoFactorPasswordBody = Schema.Struct({
  password: Schema.String.check(Schema.isMinLength(1)),
});
export type TwoFactorPasswordBody = Wire<typeof TwoFactorPasswordBody>;

export const TwoFactorCodeBody = Schema.Struct({
  code: Schema.String.check(Schema.isBetweenLength(6, 6)),
});
export type TwoFactorCodeBody = Wire<typeof TwoFactorCodeBody>;

export const ForgotPasswordBody = Schema.Struct({
  email: Email,
});
export type ForgotPasswordBody = Wire<typeof ForgotPasswordBody>;

/** Passkeys a cleanup removes: the ids the page listed. More than an account has is refused. */
const PasskeyIdsToRemove = Schema.Array(Schema.String.check(Schema.isUUID())).check(
  Schema.isMaxLength(50),
);

export const ResetPasswordBody = Schema.Struct({
  token: Schema.String,
  newPassword: Schema.String.check(Schema.isMinLength(8)),
  /** Passkeys removed together with the password change, in the same transaction. */
  removePasskeyIds: Schema.optional(PasskeyIdsToRemove),
});
export type ResetPasswordBody = Wire<typeof ResetPasswordBody>;

/** `POST /auth/reset-password/passkeys`: the reset link's token, which the listing does not spend. */
export const ResetTokenBody = Schema.Struct({ token: Schema.String });
export type ResetTokenBody = Wire<typeof ResetTokenBody>;

/**
 * `POST /auth/logout-all`. Without a body it logs out everywhere as before;
 * with passkeys to remove it first checks the password, as a single remove does.
 */
export const LogoutAllBody = Schema.Struct({
  removePasskeyIds: Schema.optional(PasskeyIdsToRemove),
  password: Schema.optional(Schema.String),
});
export type LogoutAllBody = Wire<typeof LogoutAllBody>;

/** `POST /auth/sessions/:sessionId/logout`: a session's uuid. */
export const AuthSessionParams = Schema.Struct({ sessionId: Schema.String.check(Schema.isUUID()) });
export type AuthSessionParams = Wire<typeof AuthSessionParams>;
