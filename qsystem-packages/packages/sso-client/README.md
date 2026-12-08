# `@qsystem/sso-client`

Lightweight, zero-dependency OIDC / OAuth 2.0 client SDK for integrating any Node.js, NestJS, or Next.js web application with **QSystem SSO** (`apps/sso-api`).

## Quick Start

```ts
import { QSystemSsoClient } from '@qsystem/sso-client';

const sso = new QSystemSsoClient({
  issuer: 'https://sso.company.vn',
  clientId: 'my-web-app',
  clientSecret: process.env.SSO_CLIENT_SECRET,
  redirectUri: 'https://app.company.vn/auth/sso/callback',
  postLogoutRedirectUri: 'https://app.company.vn/login',
});

// 1. Start Authorization Code + PKCE S256 login
const authReq = await sso.createAuthorizationRequest();
// Store authReq.state, authReq.nonce, authReq.codeVerifier in an httpOnly cookie, then redirect to authReq.url.

// 2. Handle callback
const { tokens, claims } = await sso.exchangeCode({
  code,
  codeVerifier,
  expectedNonce: nonce,
});

// 3. Handle Back-Channel Logout webhook
const logoutClaims = await sso.verifyBackchannelLogoutToken(logoutToken);
```
