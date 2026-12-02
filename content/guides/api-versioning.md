---
tldr: Backward compatibility is the promise that **existing clients keep working while the API evolves**. The rules differ by client: web apps redeploy in minutes, **mobile apps live for years on devices you don't control**, internal services deploy independently, and events and databases are read by code you've never seen. This guide covers what counts as a breaking change, the **tolerant reader** and **expand–contract** patterns, versioning strategies (URL, header, date-based), mobile-specific techniques (min-version gates, feature flags, server-driven defaults), event/schema compatibility, database migrations under rolling deploys, and a deprecation process.
---

## Why this is a staff-level topic

Every API change is a **distributed deployment problem**: the server and its clients never upgrade at the same instant. During a rolling deploy, old and new server versions run side by side; mobile users run versions from months ago; consumers of your Kafka topics deploy on their own schedule. A change is safe only if **every combination of old and new** keeps working.

```mermaid
flowchart LR
    subgraph Clients
      W["Web app<br/>updates in minutes"]
      M1["Android v5.2<br/>(18 months old)"]
      M2["iOS v6.0<br/>(current)"]
      P["Partner integration<br/>(updates yearly)"]
    end
    subgraph Server["API during rolling deploy"]
      S1["Pod running v41"]
      S2["Pod running v42"]
    end
    W & M1 & M2 & P --> LB["Load balancer"] --> S1 & S2
    S1 & S2 --> K["Kafka topic<br/>read by 6 other teams"]
    S1 & S2 --> DB[("Shared schema<br/>during migration")]
```

## Breaking vs non-breaking changes

**Usually safe (additive):**
- Adding a new endpoint or resource.
- Adding an **optional** request field (with a default that preserves old behaviour).
- Adding a response field (clients must ignore unknown fields).
- Adding a new optional query parameter.
- Adding a new error `code` **only if** clients were told to handle unknown codes generically.
- Relaxing validation (accepting more inputs) — usually.

**Breaking:**
- Removing or renaming a field, endpoint or parameter.
- Changing a field's **type or format** (`"id": 123` → `"id": "123"`, date format, money as float → integer).
- Making an optional request field **required**.
- **Tightening validation** (rejecting inputs that used to work).
- Changing **semantics** with the same shape (a `total` that now excludes tax; a default sort order change; a status that now means something else).
- Adding a new **enum value** that old clients can't handle (crashes in strict deserialisers — a classic mobile outage).
- Changing **error codes**, status codes or auth requirements.
- Changing **pagination** behaviour, limits or ordering guarantees.
- Changing **rate limits** downward without notice.
- Performance changes that blow client timeouts (behavioural compatibility).

> [!TIP] Hyrum's Law
> "With a sufficient number of users of an API, all observable behaviours of your system will be depended on by somebody." Undocumented ordering, timing and error text become de facto contract — so be careful what you expose, and document what you don't promise.

## The two foundational patterns

### 1. Tolerant reader (be liberal in what you accept)

Clients and servers should:
- **Ignore unknown fields** (Jackson: `FAIL_ON_UNKNOWN_PROPERTIES=false`, which is Spring Boot's default; Kotlin/Swift/Gson clients must be configured similarly).
- **Handle unknown enum values** with a fallback (`@JsonEnumDefaultValue UNKNOWN`, Swift `case unknown(String)`, Kotlin sealed class with `Unknown`).
- Not depend on field order or on absent vs null unless documented.
- Treat missing optional fields as defaults.

### 2. Expand → migrate → contract (parallel change)

Never change something in place. Add the new thing, move consumers, then remove the old.

```mermaid
flowchart LR
    E["EXPAND<br/>add new field/endpoint;<br/>write both, read old"] --> M["MIGRATE<br/>move clients/consumers;<br/>monitor old usage"]
    M --> C["CONTRACT<br/>remove old after usage → 0<br/>and sunset date passes"]
```

Example — renaming `customerName` to `fullName`:
1. **Expand:** response contains both `customerName` and `fullName`; requests accept either (prefer `fullName`).
2. **Migrate:** release clients using `fullName`; track usage of `customerName` via logs/metrics per client version.
3. **Contract:** only when old usage is ~0 **and** the deprecation window has passed, stop sending `customerName` — in a new major version if it's public.

## Versioning strategies

| Strategy | Example | Pros | Cons |
|---|---|---|---|
| **URL path** | `/v1/orders`, `/v2/orders` | Obvious, easy routing/caching/docs | Coarse; tempts big-bang rewrites |
| **Header / media type** | `Accept: application/vnd.acme.v2+json` or `Api-Version: 2` | Clean URLs; per-resource versions | Less visible; harder to test in a browser; cache must `Vary` |
| **Query param** | `?version=2` | Easy | Messy; caching pitfalls |
| **Date-based (Stripe-style)** | `Stripe-Version: 2024-06-20`; account pinned to a version | Fine-grained, continuous evolution; each client upgrades deliberately | Needs a compatibility layer that transforms responses between versions |
| **No versions, only additive evolution** | GraphQL schema evolution with `@deprecated` | No version sprawl | Requires strict discipline; removal still needs a process |

**Practical recommendation:**
- **Public/partner REST:** URL major version (`/v1`) + strictly additive changes within it; reserve `/v2` for genuine redesigns. Large platforms with many integrators benefit from **date-based versions** with a transformation layer.
- **Internal services:** additive evolution + contract tests; version in the package/proto (`acme.orders.v1`).
- **gRPC/Protobuf:** never reuse or renumber field tags; `reserved` removed tags/names; add fields with new tags; new major = new package.
- **GraphQL:** evolve the schema additively; `@deprecated(reason:)`; track field usage before removal.

**Version the minimum:** a major version is a fork you must run, secure and support. Most teams overuse `/v2`.

### Implementing a compatibility layer (date-based style)

The core implements only the **latest** behaviour. Requests and responses pass through a chain of small **version transformers**, each undoing one change for older versions:

```
latest response → [2026-09 → 2026-03 transformer] → [2026-03 → 2025-10 transformer] → client pinned at 2025-10
```

Each change ships with its downgrade transformer and tests. This keeps the core clean while honouring every old version.

## Web vs mobile vs partner compatibility

### Web applications
- You deploy the frontend yourself, but **users keep tabs open for days** and CDNs cache old bundles. During a deploy, old JS may call new APIs and new JS may hit old pods.
- Make API changes **backward and forward compatible for at least one deploy cycle**; deploy the server (expand) before the client relies on it.
- **Version static assets** (content-hashed bundles) and keep previous bundles available for a while so lazy-loaded chunks don't 404.
- Detect stale clients (build ID header) and prompt a refresh for breaking UI changes.

### Mobile applications (the hard case)
You **cannot force everyone to upgrade**: app store review delays, users who disable updates, old OS versions that can't install new builds. Assume **every app version you ever released is still calling you**.

Techniques:
1. **Send client metadata on every request:** `X-App-Version: 6.3.1`, `X-Platform: android`, `X-OS-Version`, `X-Device-Id`. Log and dashboard traffic by version.
2. **Long support windows:** e.g. support every version from the last 12–24 months; know your long tail.
3. **Min-version gate / force update:** an endpoint (or Remote Config) returning `minSupportedVersion` and `recommendedVersion`. Below minimum → blocking "please update" screen; below recommended → soft prompt. This is your emergency brake for security fixes or impossible-to-support versions — build it into **version 1.0**, because you can't add it later to apps already in the wild.
4. **Server-driven behaviour:** feature flags and remote config so features can be enabled/disabled per app version without a release. Server-driven UI (the server sends layout/components) for frequently changing screens.
5. **Version-aware responses:** the server can shape responses based on `X-App-Version` (e.g. omit a new enum value for versions that can't handle it, map new states to an old equivalent).
6. **Robust client parsing:** unknown fields ignored, unknown enum → `UNKNOWN` with graceful UI, nullable fields handled, no crashes on unexpected data. Test new server responses against **old app builds** in CI (keep a matrix of supported builds).
7. **Kill switches** for features and for whole app versions with critical bugs.
8. **Backend-for-frontend (BFF):** a mobile BFF can absorb backend changes and keep mobile contracts stable.

> [!TIP] Ship the brake before the car
> The force-update mechanism, client version headers and tolerant parsing must exist in the first app release. Every later mistake depends on them.

### Partners and public APIs
- Publish a **versioning and deprecation policy** (e.g. 12 months' notice before removing anything, 6 months for security-driven changes).
- **Changelog**, migration guides, SDK releases, sandbox environments.
- **Per-integrator usage tracking** to contact remaining users of deprecated features directly.

## Deprecation and sunset process

1. **Announce:** docs, changelog, email to affected clients (found via usage logs).
2. **Signal in the protocol:** `Deprecation: @1767225600` (RFC 9745) and `Sunset: Wed, 30 Jun 2027 00:00:00 GMT` (RFC 8594) headers plus a `Link: <…migration-guide>; rel="deprecation"`.
3. **Measure:** dashboards of calls to deprecated endpoints/fields by client and app version.
4. **Brownouts:** before final removal, briefly disable the old behaviour (e.g. 10 minutes, then an hour) at announced times so forgotten integrations surface.
5. **Remove** only after the date passes and usage is negligible; keep returning a clear error (e.g. 410 Gone with a migration link) rather than a confusing 404.

## Events and messages: schema compatibility

Kafka topics are APIs read by consumers you may not know. Use a **schema registry** (Avro/Protobuf/JSON Schema) with an enforced compatibility mode:

| Mode | Guarantee | Allowed changes (Avro, simplified) | Deploy order |
|---|---|---|---|
| **BACKWARD** (common default) | New consumers can read old data | Delete fields; add fields **with defaults** | Upgrade consumers first |
| **FORWARD** | Old consumers can read new data | Add fields; delete fields **with defaults** | Upgrade producers first |
| **FULL** | Both | Add/delete only fields with defaults | Any order |
| **`…_TRANSITIVE`** | Against all previous versions, not just the last | Same, checked transitively | Important for replays of old data |

Event design rules:
- Include **`eventId`, `eventType`, `schemaVersion`, `occurredAt`, `aggregateId`, trace ID**.
- Never change the meaning of an existing field; add a new one.
- For incompatible changes, publish a **new event type or topic** (`order.v2`) and dual-publish during migration.
- Remember **replays**: consumers reprocessing a compacted or long-retention topic will see very old schemas — use transitive compatibility.

## Databases: compatibility during rolling deploys

During a rolling deployment, **old and new code run against the same schema**. Every migration must be compatible with both.

**Renaming a column the safe way (expand–contract):**

| Release | Schema | Code |
|---|---|---|
| R1 | Add `full_name` (nullable) | Write both `customer_name` and `full_name`; read `customer_name` |
| (job) | Backfill `full_name` in batches | — |
| R2 | — | Read `full_name` (fallback to old if null); still write both |
| R3 | — | Write only `full_name` |
| R4 | Drop `customer_name` | — |

Other rules:
- **Never** combine a schema change and the code that requires it in the same deploy step.
- Adding a NOT NULL column: add nullable → backfill → add constraint (Postgres: `NOT VALID` then `VALIDATE CONSTRAINT`).
- Big indexes: `CREATE INDEX CONCURRENTLY` (Postgres) / online DDL tools (gh-ost, pt-online-schema-change) for MySQL.
- Avoid long locks: set `lock_timeout`, batch updates.
- Migrations run **before** the new code rolls out and must be safe for the old code still running.

More: [Stripe's online migrations](#/blog/stripe-migrations), [Figma's sharding migration](#/blog/figma-sharding).

## Contract testing and governance

- **Consumer-driven contract tests** (Pact, Spring Cloud Contract): consumers publish expectations; provider CI fails if a change breaks any consumer.
- **Breaking-change detection** in CI: `openapi-diff`/`oasdiff` for OpenAPI, `buf breaking` for Protobuf, schema registry compatibility checks for events.
- **API review** (lightweight design review for new endpoints and any breaking change).
- **Style guide and linter** (naming, pagination, errors, IDs) so APIs feel like one product.

## Decision guide

| Situation | Approach |
|---|---|
| Need a new optional field | Add it; tolerant readers ignore it |
| Rename/retype a field | Expand–contract within the version |
| New enum value | Ensure clients handle unknown; for old mobile versions, map server-side by app version |
| Genuinely incompatible redesign | New major version (`/v2`, new proto package, new topic) and run both |
| Many external integrators, frequent changes | Date-based versions + transformation layer |
| Emergency: old app versions broken/insecure | Min-version gate / force update |

> [!INTERVIEW]
> - *What counts as a breaking change?* Removing/renaming fields, type or semantic changes, new required inputs, tighter validation, new enum values strict clients can't parse, changed error/status codes or pagination behaviour.
> - *How do you version a REST API?* Prefer additive evolution within a major URL version; new major only for redesigns; consider date-based versions with transformers for large public APIs; always with a deprecation policy.
> - *How do you handle backward compatibility for mobile apps that can't be force-updated?* Version headers, long support windows, tolerant parsing, server-side shaping by app version, feature flags/remote config, BFF, and a min-version force-update gate built in from v1.
> - *How do you rename a DB column with zero downtime?* Expand–contract: add, dual-write, backfill, switch reads, stop old writes, drop.
> - *Avro BACKWARD vs FORWARD compatibility?* New readers read old data vs old readers read new data; determines deploy order of consumers and producers.
> - *How do you safely remove a deprecated endpoint?* Announce, Deprecation/Sunset headers, measure usage per client, brownouts, then remove with 410 and migration link.

## Key takeaways

1. Old and new versions always coexist — design for every combination.
2. Additive changes + tolerant readers handle most evolution without new versions.
3. Expand–contract is the universal recipe for APIs, events and schemas.
4. Mobile needs version telemetry, tolerant parsing and a force-update gate from day one.
5. Make breaking changes visible early with contract tests, diff checks and a deprecation process.
