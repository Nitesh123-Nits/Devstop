---
tldr: Most API breaches aren't exotic exploits — they're **missing authorization checks**, over-exposed data, absent rate limits and leaked secrets. This playbook organises API security the way a senior reviewer does: identity (OAuth2/OIDC, JWT validation, mTLS), **authorization at the object and field level**, input handling, data exposure, abuse prevention, transport and secrets, service-to-service trust, logging and auditing — mapped to the **OWASP API Security Top 10** with Spring Security specifics.
---

## The threat model first

For every API, ask:
- **Who are the callers?** Anonymous users, logged-in users, admins, other services, partners, scripts.
- **What's valuable?** PII, money movement, account takeover, business data, compute (expensive endpoints).
- **What can a caller control?** Every field in the path, query, headers and body — including IDs that point at other people's data.
- **What's the blast radius** if a token, key or service is compromised?

## OWASP API Security Top 10 (2023) — what each means in practice

| # | Risk | What it looks like | Primary defence |
|---|---|---|---|
| API1 | **Broken Object Level Authorization (BOLA)** | `GET /orders/123` returns someone else's order | Check ownership/permission of **every object** on **every request** |
| API2 | Broken Authentication | Weak tokens, no expiry, credential stuffing works | Standard OAuth2/OIDC, short-lived tokens, MFA, rate limits on login |
| API3 | Broken Object Property Level Authorization | Response leaks `passwordHash`; client can set `isAdmin` via mass assignment | Explicit response DTOs; allow-listed request DTOs |
| API4 | Unrestricted Resource Consumption | No pagination limits, huge uploads, expensive queries | Limits, quotas, timeouts, rate limiting, cost controls |
| API5 | Broken Function Level Authorization | Regular user calls `/admin/refunds` | Role/permission checks per endpoint, deny by default |
| API6 | Unrestricted Access to Sensitive Business Flows | Bots buy all tickets, mass account creation | Business-level limits, bot detection, step-up verification |
| API7 | Server-Side Request Forgery (SSRF) | "Fetch this URL" hits `169.254.169.254` metadata service | Allow-lists, block internal ranges, egress proxies, IMDSv2 |
| API8 | Security Misconfiguration | Verbose errors, open CORS, default credentials, debug endpoints | Hardened defaults, config review, actuator lock-down |
| API9 | Improper Inventory Management | Forgotten `/v1` or staging API without protections | API inventory, gateway as single entry, retire old versions |
| API10 | Unsafe Consumption of APIs | Trusting third-party API responses blindly | Validate, timeout and sandbox third-party data |

## 1. Authentication

**Users (web and mobile):**
- Use **OAuth 2.x / OpenID Connect** with a proven identity provider (Keycloak, Auth0/Okta, Cognito, Entra ID) instead of homegrown login.
- **Authorization Code flow with PKCE** for SPAs and mobile apps. No implicit flow; no passwords sent to your API from third-party apps.
- **Short-lived access tokens** (5–15 minutes) + **refresh tokens** with rotation and revocation; store refresh tokens securely (httpOnly, Secure, SameSite cookies for web via a BFF; Keychain/Keystore on mobile).
- **MFA / step-up authentication** for sensitive actions (payout changes, password/email change).
- Protect login/OTP endpoints with rate limits, lockout/backoff and breached-password checks.

**JWT validation on every request** (Spring: `spring-boot-starter-oauth2-resource-server`):
- Verify **signature** with keys from the issuer's JWKS (cache, rotate); reject `alg: none` and unexpected algorithms.
- Validate **`iss`, `aud`, `exp`, `nbf`**; small clock skew allowance.
- Keep tokens small; don't put sensitive data in JWT payloads (they're only base64-encoded).
- JWTs can't be revoked before expiry — that's why they're short-lived; for immediate revocation use opaque tokens with introspection or a deny-list for high-risk cases.

**Machines:**
- **Service-to-service:** mTLS (often via a service mesh with SPIFFE identities) and/or OAuth2 **client credentials** tokens scoped per service.
- **Partners:** OAuth2 client credentials or signed requests (HMAC with timestamp + nonce to prevent replay); API keys only as identification, combined with other controls, rotated and scoped.

## 2. Authorization — where most breaches happen

**Deny by default.** Every endpoint explicitly declares who can call it.

**Three levels:**
1. **Function level:** can this role call this endpoint at all? (`@PreAuthorize("hasAuthority('SCOPE_orders:write')")`).
2. **Object level (BOLA):** can *this* user access *this* order? Check on every request, in the service layer, **using server-side identity**, never an ID from the request body (example below).
3. **Property level:** which fields can this user see or modify? Separate DTOs per audience (`OrderPublicView`, `OrderAdminView`); never bind requests directly to entities (mass assignment).

Object-level check in practice:

```java
Order order = orderRepository.findByIdAndTenantId(orderId, currentUser.tenantId())
    .orElseThrow(NotFoundException::new);     // 404, don't reveal existence
if (!policy.canView(currentUser, order)) throw new NotFoundException();
```

Scoping queries by tenant/owner (`WHERE tenant_id = ?`) makes the safe path the default. In multi-tenant systems, consider Postgres **row-level security** or Hibernate filters as a second safety net.

**Model choice:** RBAC for coarse roles, ABAC for attribute rules (region, plan, ownership), **ReBAC** for sharing and hierarchies (documents shared with groups — see [Zanzibar](#/paper/zanzibar)). Centralise policy in a library or service (OPA, OpenFGA/SpiceDB, Spring `AuthorizationManager`) so rules aren't scattered across controllers.

**Test it:** automated tests that user A cannot read/update/delete user B's resources for **every** endpoint — BOLA tests are cheap and catch the most common critical bug.

## 3. Input handling

- **Validate everything** at the boundary: types, ranges, lengths, formats, enums (Bean Validation `@Valid`, `@Size`, `@Pattern`); reject unknown fields on security-sensitive endpoints if appropriate.
- **Parameterised queries only** (JPA/JdbcTemplate parameters); never concatenate SQL, JPQL, LDAP or shell commands.
- **Limit sizes:** request body (`server.tomcat.max-http-form-post-size`, gateway limits), JSON depth and array lengths, upload size and type (verify by content, not extension), GraphQL query depth/complexity.
- **Output encoding** for anything rendered in HTML; set `Content-Type` correctly and `X-Content-Type-Options: nosniff`.
- **SSRF:** if the API fetches user-supplied URLs (webhooks, image import), allow-list schemes and hosts, resolve and block private/link-local ranges (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, IPv6 equivalents), disable redirects or re-validate, and route through an egress proxy.
- **Deserialisation:** never deserialise untrusted data into arbitrary types (disable Jackson default typing; avoid Java native serialisation).
- **ReDoS:** avoid catastrophic regexes on user input ([Cloudflare's outage](#/blog/cloudflare-outage-2019)).

## 4. Data exposure and privacy

- **Return only what the client needs** — explicit response DTOs, no `SELECT *` entities serialised to JSON.
- **Minimise PII**: collect less, mask in responses (`****1234`), encrypt sensitive columns at rest (application-level encryption or KMS envelope encryption for highly sensitive fields), tokenise card data to stay out of PCI scope.
- **Consistent 404s** for unauthorized objects to avoid enumeration; non-sequential IDs.
- **Error messages** without stack traces, SQL, internal hostnames or versions.
- **Data residency and retention** rules enforced in storage and backups; right-to-erasure workflows.

## 5. Abuse prevention

- **Rate limits** per user, per IP, per API key and per tenant; stricter for auth endpoints and expensive operations ([rate limiting](#/concept/rate-limiting)).
- **Quotas and cost limits** for heavy operations (exports, search, AI calls).
- **Business-flow protection:** velocity checks (5 payment attempts/minute), CAPTCHA or device attestation (Play Integrity / App Attest) for signup and checkout bots, step-up verification.
- **Pagination caps and timeouts** to prevent resource exhaustion.
- **Webhook security:** sign payloads (HMAC-SHA256 over timestamp + body), receivers verify signature and reject old timestamps (replay protection).

## 6. Transport, configuration and secrets

- **TLS 1.2+ everywhere**, HSTS on web domains; TLS internally too (mesh mTLS) — "inside the VPC" is not a trust boundary.
- **CORS:** explicit allowed origins, never `*` with credentials.
- **Security headers** for browser clients (CSP, HSTS, X-Content-Type-Options, frame-ancestors).
- **Spring Boot Actuator:** expose only `health`/`info` publicly; secure the rest on a separate management port/network.
- **Secrets** in a vault (AWS Secrets Manager, HashiCorp Vault, Kubernetes secrets with encryption + external secrets operator) — never in code, images or Git; rotate regularly; scan repos for leaked secrets.
- **Least-privilege IAM** for services and databases (separate DB users per service, no superuser at runtime).
- **Dependency hygiene:** SBOMs, vulnerability scanning (Dependabot/Renovate, OWASP Dependency-Check, Trivy), fast patching ([fleet-wide upgrades](#/blog/spotify-fleet)).

## 7. The gateway's role (and its limits)

An API gateway (Spring Cloud Gateway, Kong, Apigee, AWS API Gateway, Envoy) centralises **TLS termination, authentication (token validation), rate limiting, request size limits, WAF rules, IP filtering and logging**. But **object-level authorization must stay in the service** — the gateway doesn't know whether order 123 belongs to the caller.

```mermaid
flowchart LR
    C["Client"] -->|"TLS + access token"| G["API Gateway / WAF<br/>authN, rate limits, size limits,<br/>schema validation"]
    G -->|"mTLS + propagated identity"| S["Order service<br/>function + object + field authZ,<br/>validation, business limits"]
    S -->|"least-privilege creds"| DB[("DB: tenant-scoped queries,<br/>RLS, encrypted columns")]
    S -.->|"audit events"| A["Audit log (append-only)"]
```

## 8. Logging, auditing and detection

- **Audit log** for security-relevant actions (logins, permission changes, data exports, payouts): who, what, when, from where, result — append-only, retained per compliance needs.
- **Never log** passwords, tokens, full card numbers, secrets; mask PII in logs.
- **Detect anomalies:** spikes in 401/403/404 per client (enumeration), unusual export volumes, impossible travel, many accounts from one device.
- **Incident readiness:** ability to revoke tokens/keys quickly, disable a client or feature, and rotate secrets.

## Security review checklist

| Area | Check | ✓ |
|---|---|---|
| AuthN | OIDC/OAuth2, PKCE for public clients, short-lived tokens, refresh rotation, MFA for sensitive actions | |
| JWT | Signature via JWKS, `iss`/`aud`/`exp` validated, no sensitive claims | |
| AuthZ | Deny by default; function, object and property level; BOLA tests for every endpoint | |
| Input | Bean Validation, size limits, parameterised queries, SSRF protections, safe deserialisation | |
| Output | Explicit DTOs, masked PII, generic errors, non-sequential IDs | |
| Abuse | Rate limits, quotas, business-flow limits, bot protection, signed webhooks | |
| Transport | TLS everywhere, mTLS internally, strict CORS, security headers | |
| Secrets | Vault, rotation, no secrets in code/logs, least-privilege IAM | |
| Ops | Actuator locked down, dependency scanning, audit logs, anomaly alerts, revocation runbook | |
| Inventory | All APIs behind the gateway; old versions retired; docs current | |

> [!TIP] Authorization is a data-access problem
> Write repository methods that *require* the caller's tenant or owner (`findByIdAndOwnerId`). When the only way to fetch an object includes the access check, BOLA bugs become hard to write.

> [!INTERVIEW]
> - *What is BOLA and how do you prevent it?* Accessing another user's object by changing an ID; enforce ownership/permission checks per object per request, scope queries by tenant/owner, return 404, test cross-user access.
> - *How do you validate a JWT?* Verify signature with issuer JWKS, check alg, iss, aud, exp/nbf; keep tokens short-lived; don't trust unverified claims.
> - *Why not do all authorization in the API gateway?* The gateway lacks domain context for object/field-level decisions; it handles authN, coarse scopes and rate limits.
> - *How do you secure service-to-service calls?* mTLS (mesh/SPIFFE), client-credentials tokens with scopes, network policies, least privilege.
> - *How do you protect a webhook endpoint?* HMAC signature over timestamp+body, reject stale timestamps, idempotent processing by event ID, allow-list sources if possible.
> - *How do you prevent SSRF?* Scheme/host allow-lists, block private and metadata IP ranges after DNS resolution, no blind redirects, egress proxy.

## Key takeaways

1. Use standard identity (OIDC/OAuth2) and validate tokens rigorously.
2. Authorize at function, object and property level — on every request.
3. Validate input, limit resource usage, and expose only necessary data.
4. Secure transport and secrets everywhere, including internal traffic.
5. Audit, detect and be ready to revoke quickly.
