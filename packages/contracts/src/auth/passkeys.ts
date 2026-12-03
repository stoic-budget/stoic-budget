import * as Schema from 'effect/Schema';
import { optionalNullable } from '../common/requests';
import { Timestamp, type Wire } from '../common/wire';

/** WebAuthn's base64url text: credential ids, challenges, user handles. */
const Base64Url = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]*$/, { message: 'Expected base64url text' }),
);
/** A base64url field of a browser answer, capped so a body cannot carry megabytes. */
const Base64UrlField = (maxLength: number) => Base64Url.check(Schema.isMaxLength(maxLength));

const CredentialDescriptor = Schema.Struct({
  id: Base64Url,
  type: Schema.Literal('public-key'),
  transports: Schema.optional(Schema.Array(Schema.String)),
});

const UserVerification = Schema.Literals(['required', 'preferred', 'discouraged']);

/** What `navigator.credentials.get()` needs, as JSON (PublicKeyCredentialRequestOptionsJSON). */
export const PasskeyRequestOptions = Schema.Struct({
  challenge: Base64Url,
  rpId: Schema.String,
  timeout: Schema.Number,
  userVerification: UserVerification,
  /** Empty for a sign-in without an e-mail: the authenticator offers its own passkeys. */
  allowCredentials: Schema.Array(CredentialDescriptor),
});
export type PasskeyRequestOptions = Wire<typeof PasskeyRequestOptions>;

/** What `navigator.credentials.create()` needs, as JSON (PublicKeyCredentialCreationOptionsJSON). */
export const PasskeyCreationOptions = Schema.Struct({
  challenge: Base64Url,
  rp: Schema.Struct({ id: Schema.String, name: Schema.String }),
  user: Schema.Struct({ id: Base64Url, name: Schema.String, displayName: Schema.String }),
  pubKeyCredParams: Schema.Array(
    Schema.Struct({ alg: Schema.Number, type: Schema.Literal('public-key') }),
  ),
  timeout: Schema.Number,
  /** The passkeys the account already has, so one authenticator is not added twice. */
  excludeCredentials: Schema.Array(CredentialDescriptor),
  authenticatorSelection: Schema.Struct({
    residentKey: Schema.Literals(['required', 'preferred', 'discouraged']),
    requireResidentKey: Schema.Boolean,
    userVerification: UserVerification,
  }),
  attestation: Schema.Literals(['none', 'indirect', 'direct', 'enterprise']),
});
export type PasskeyCreationOptions = Wire<typeof PasskeyCreationOptions>;

/** One row of `GET /auth/passkeys`. The key itself never leaves the server. */
export const Passkey = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** `multiDevice`: synced by a password manager; `singleDevice`: bound to one authenticator. */
  deviceType: Schema.Literals(['singleDevice', 'multiDevice']),
  backedUp: Schema.Boolean,
  createdAt: Timestamp,
  lastUsedAt: Schema.NullOr(Timestamp),
});
export type Passkey = Wire<typeof Passkey>;

export const PasskeyList = Schema.Array(Passkey);
export type PasskeyList = Wire<typeof PasskeyList>;

const ClientExtensionResults = Schema.Record(Schema.String, Schema.Unknown);
const AuthenticatorAttachment = Schema.optional(
  Schema.NullOr(Schema.Literals(['platform', 'cross-platform'])),
);

/** The browser's answer to `create()`, base64url-encoded (RegistrationResponseJSON). */
export const PasskeyAttestation = Schema.Struct({
  id: Base64UrlField(2048),
  rawId: Base64UrlField(2048),
  type: Schema.Literal('public-key'),
  response: Schema.Struct({
    clientDataJSON: Base64UrlField(8192),
    attestationObject: Base64UrlField(65536),
    transports: Schema.optional(Schema.Array(Schema.String.check(Schema.isMaxLength(32)))),
    authenticatorData: Schema.optional(Base64UrlField(65536)),
    publicKeyAlgorithm: Schema.optional(Schema.Number),
    publicKey: Schema.optional(Base64UrlField(8192)),
  }),
  authenticatorAttachment: AuthenticatorAttachment,
  clientExtensionResults: ClientExtensionResults,
});
export type PasskeyAttestation = Wire<typeof PasskeyAttestation>;

/** The browser's answer to `get()`, base64url-encoded (AuthenticationResponseJSON). */
export const PasskeyAssertion = Schema.Struct({
  id: Base64UrlField(2048),
  rawId: Base64UrlField(2048),
  type: Schema.Literal('public-key'),
  response: Schema.Struct({
    clientDataJSON: Base64UrlField(8192),
    authenticatorData: Base64UrlField(8192),
    signature: Base64UrlField(2048),
    userHandle: Schema.optional(Schema.NullOr(Base64UrlField(256))),
  }),
  authenticatorAttachment: AuthenticatorAttachment,
  clientExtensionResults: ClientExtensionResults,
});
export type PasskeyAssertion = Wire<typeof PasskeyAssertion>;

/** A passkey's own label, as the user typed it. The server trims it and refuses a blank one. */
export const PasskeyName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60));

/** `POST /auth/passkeys/registration-options`: adding a passkey re-checks the password. */
export const PasskeyPasswordBody = Schema.Struct({
  password: Schema.String.check(Schema.isMinLength(1)),
});
export type PasskeyPasswordBody = Wire<typeof PasskeyPasswordBody>;

/** `POST /auth/passkeys`. */
export const PasskeyRegistrationBody = Schema.Struct({
  name: PasskeyName,
  credential: PasskeyAttestation,
});
export type PasskeyRegistrationBody = Wire<typeof PasskeyRegistrationBody>;

/**
 * `PATCH /auth/passkeys/:passkeyId`. Renaming re-checks the password too: a
 * stolen session must not dress its own passkey up as the owner's laptop.
 */
export const PasskeyRenameBody = Schema.Struct({
  name: PasskeyName,
  password: PasskeyPasswordBody.fields.password,
});
export type PasskeyRenameBody = Wire<typeof PasskeyRenameBody>;

/** `POST /auth/passkey-login`. */
export const PasskeySignInBody = Schema.Struct({
  credential: PasskeyAssertion,
  rememberMe: optionalNullable(Schema.Boolean),
});
export type PasskeySignInBody = Wire<typeof PasskeySignInBody>;

/** `/auth/passkeys/:passkeyId`: a passkey's uuid. */
export const PasskeyParams = Schema.Struct({ passkeyId: Schema.String.check(Schema.isUUID()) });
export type PasskeyParams = Wire<typeof PasskeyParams>;
