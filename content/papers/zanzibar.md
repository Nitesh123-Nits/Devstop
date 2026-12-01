---
tldr: Zanzibar is Google's global authorization system behind Drive, YouTube, Photos, Cloud and more. Permissions are stored as **relation tuples** (`object#relation@user`), with **namespace configs** that define how relations derive from each other (e.g. editors are also viewers; viewers of a folder can view its docs). It answers **"can user U do R on object O?"** in milliseconds at millions of checks per second, and solves the **"new enemy" problem** with **zookies** — consistency tokens built on Spanner's TrueTime. It inspired SpiceDB, OpenFGA, Permify and the whole ReBAC movement.
---

## Why this paper exists

Every Google product needs access control: who can view this document, comment on this video, administer this Cloud project? Implementing ACLs separately in each product meant duplicated effort, inconsistent semantics, and no way to express cross-product sharing (e.g. sharing a Drive file with a Google Group).

Zanzibar provides **one uniform data model and API** for authorization, with requirements:
- **Correctness:** respect user intent, including ordering of ACL changes and content changes.
- **Flexibility:** support many products' policies.
- **Low latency:** checks sit on the critical path of every request.
- **High availability and scale:** trillions of ACLs, millions of authorization checks per second.

## Data model: relation tuples

```
<tuple> ::= <object>#<relation>@<user>
<object> ::= <namespace>:<object_id>
<user>   ::= <user_id> | <object>#<relation>     (a "userset")
```

Examples:
- `doc:readme#owner@10` — user 10 owns doc readme.
- `group:eng#member@11` — user 11 is a member of group eng.
- `doc:readme#viewer@group:eng#member` — members of group eng can view doc readme.
- `doc:readme#parent@folder:A#...` — doc readme is inside folder A.

Usersets make groups and nesting natural: permission checks become **graph traversal**.

## Namespace configuration: userset rewrites

Each namespace (e.g. `doc`) declares its relations and how they're computed:

```
name: "doc"
relation { name: "owner" }
relation { name: "editor"
  userset_rewrite { union { child { _this {} } child { computed_userset { relation: "owner" } } } } }
relation { name: "viewer"
  userset_rewrite { union {
    child { _this {} }
    child { computed_userset { relation: "editor" } }
    child { tuple_to_userset { tupleset { relation: "parent" } computed_userset { object: $TUPLE_USERSET_OBJECT relation: "viewer" } } } } } }
```

Meaning: editors include owners; viewers include direct viewers, editors, and viewers of the parent folder. Policies are data plus config — products don't write traversal code.

## API

- **Read:** read tuples.
- **Write:** add/remove tuples, with optimistic concurrency.
- **Watch:** stream tuple changes (for building secondary indexes).
- **Check:** "does user U have relation R on object O?" — the hot path.
- **Expand:** return the effective userset tree for a relation (for debugging and building indexes).

## The "new enemy" problem and zookies

Two ordering bugs authorization must avoid:
1. **Ignoring ACL update order:** Alice removes Bob from a folder, then adds new content to it. If the check sees the new content but the old ACL, Bob sees content he shouldn't.
2. **Misapplying old ACLs to new content:** Alice removes Bob from a doc's ACL, then asks Charlie to add new contents; a check evaluated at a snapshot before the ACL change could expose the new content to Bob.

```mermaid
sequenceDiagram
    participant App as Product (e.g. Drive)
    participant Z as Zanzibar
    App->>Z: Write ACL change (remove Bob)
    Z-->>App: zookie (encodes commit timestamp)
    App->>App: store zookie with the content version
    App->>Z: Check(Bob, view, doc, zookie)
    Z-->>App: evaluated at snapshot ≥ zookie → DENY
```

Zanzibar stores tuples in **Spanner**, whose TrueTime gives **external consistency**. When content changes, the client asks Zanzibar for a **zookie** — an opaque token encoding a timestamp at least as new as the latest relevant ACL write — and stores it with the content. Later checks pass the zookie, and Zanzibar evaluates the check at a snapshot **at least as fresh** as that timestamp. This guarantees ACL changes are respected for newer content, while still letting Zanzibar choose a slightly stale (but sufficient) snapshot that's likely cached — balancing consistency and latency.

> [!TIP] Consistency where it matters, staleness where it's safe
> Zookies let each check demand "at least as new as this content", not "the absolute latest". That bounded staleness unlocks caching without the new-enemy bug.

## Making it fast

- **Distributed caching** of check results and intermediate usersets across Zanzibar servers, with consistent hashing so the same subproblems land on the same server; **request deduplication** for concurrent identical checks.
- **Leopard indexing:** a specialised in-memory index that flattens deeply nested groups into sets for fast intersection, updated incrementally from the Watch stream.
- **Hot-spot handling:** popular objects and groups cause concentrated load; Zanzibar detects and prefetches/caches them, and delays cancelling of slow subrequests.
- **Performance isolation** across clients with quotas.

Reported scale: over **two trillion** relation tuples, more than **10 million** client queries per second, with 95th-percentile latency of a few milliseconds for checks and availability above five nines over years of operation.

## What it changed

- Defined **relationship-based access control (ReBAC)** as a practical model.
- Open-source and commercial reimplementations: **SpiceDB** (AuthZed), **OpenFGA** (Auth0/Okta, CNCF), **Permify**, **Ory Keto**, **Warrant**.

## In your stack

- **Centralise authorization** as a service (OpenFGA/SpiceDB) when many microservices need consistent, shareable permissions — instead of scattered `if (user.role == ...)` checks.
- Model permissions as **relations and inheritance** (org → workspace → project → document), not giant role tables.
- Enforce at the **resource level** in Spring Security with a custom `PermissionEvaluator` or `AuthorizationManager` that calls the authz service, with short-TTL caching.
- **Filter lists** (show only documents a user can see) need lookup APIs or indexes — don't check each item one by one.
- Use **consistency tokens** (or read-your-writes) after permission changes, so a revoked user can't see newly created content.

> [!INTERVIEW]
> - *RBAC vs ABAC vs ReBAC?* Roles vs attributes vs relationships/graphs; Zanzibar is ReBAC.
> - *What is the new enemy problem?* Applying an old ACL snapshot to new content, exposing it to a removed user.
> - *How would you design authorization for Google Drive-like sharing?* Tuples, inheritance rewrites, check/expand APIs, caching, consistency tokens.

## Key takeaways

1. One authorization service with a uniform model beats per-product ACLs.
2. Relation tuples + userset rewrites express groups, inheritance and sharing.
3. Authorization checks are graph traversals; caching and indexing make them fast.
4. Zookies give bounded staleness that respects ACL ordering.
5. Authorization is critical-path infrastructure: latency and availability are features.
