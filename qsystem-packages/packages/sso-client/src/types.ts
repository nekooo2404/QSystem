export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
  revocation_endpoint?: string;
  introspection_endpoint?: string;
  end_session_endpoint?: string;
  response_types_supported: string[];
  subject_types_supported: string[];
  id_token_signing_alg_values_supported: string[];
  scopes_supported: string[];
  code_challenge_methods_supported: string[];
  backchannel_logout_supported?: boolean;
  backchannel_logout_session_supported?: boolean;
}

export interface RsaJwk {
  kty: 'RSA';
  use?: 'sig';
  alg?: 'RS256';
  kid: string;
  n: string;
  e: string;
}

export interface JwksDocument {
  keys: RsaJwk[];
}

export interface SsoClientConfig {
  issuer: string;
  discoveryIssuer?: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  scopes?: string[];
  postLogoutRedirectUri?: string;
  clockToleranceSeconds?: number;
  cacheTtlMs?: number;
  jwksRefreshCooldownMs?: number;
  unknownKidTtlMs?: number;
  staleWindowMs?: number;
  fetchImpl?: typeof fetch;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  state: string;
  nonce: string;
}

export interface AuthorizationRequestResult {
  url: string;
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
}

export interface OidcTokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
}

export interface OidcIdTokenClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nbf?: number;
  nonce?: string;
  sid?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  groups?: string[];
  amr?: string[];
  [key: string]: unknown;
}

export interface OidcUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  groups?: string[];
  [key: string]: unknown;
}

export interface BackchannelLogoutClaims {
  iss: string;
  sub?: string;
  sid?: string;
  aud: string | string[];
  iat: number;
  exp?: number;
  jti: string;
  events: Record<string, Record<string, unknown>>;
}

export class SsoClientError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'SsoClientError';
    this.code = code;
    this.status = status;
  }
}
