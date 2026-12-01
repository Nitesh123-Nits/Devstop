---
tldr: Beyond the canvas, Figma's UI (file browser, comments, team settings) needs data that updates in real time when other people change things. **LiveGraph** is Figma's real-time data-fetching layer: clients subscribe to queries, LiveGraph serves them from Postgres, and it **tails the Postgres replication stream (WAL)** to know when results change and push updates — giving every view live data without every team building its own pub/sub.
---

## The problem

Figma is collaborative by nature. The design canvas uses its [multiplayer system](#/blog/figma-multiplayer), but the rest of the product — file lists, comments, permissions, team membership — also needs to update live: when a teammate renames a file or adds a comment, your view should change without a refresh.

Doing this ad hoc meant every feature built its own invalidation and push logic: fetch data via APIs, then subscribe to custom events and patch the UI. That's error-prone (missed events → stale UI) and slows feature development.

## LiveGraph's approach

```mermaid
flowchart LR
    C["Client (React)"] -->|"subscribe to view / query"| LG["LiveGraph server"]
    LG -->|"initial query"| PG[("Postgres primary/replicas")]
    PG -->|"WAL / logical replication stream"| LG
    LG -->|"which subscriptions are affected?"| LG
    LG -->|"push updated results"| C
```

- **Declarative subscriptions:** clients request data through a GraphQL-like schema of views (e.g. "files in this project with their owners"). The client library keeps results updated.
- **Database as the source of truth:** instead of relying on application code to publish events for every change, LiveGraph **tails the Postgres replication log**. Every committed row change flows through it, so no code path can "forget" to notify.
- **Invalidation and refetch:** when a change affects a subscribed query, LiveGraph re-runs or patches the query and pushes the new result. Caching of query results reduces database load.
- **Consistency:** because updates come from the committed log, clients see changes in commit order and only after they're durable.

Figma later described scaling LiveGraph substantially as usage grew (redesigning caching and invalidation to handle many more subscriptions), but the core idea stayed: **derive real-time updates from the database's change log**.

> [!TIP] Let the database tell you what changed
> Application-level events are only as reliable as the developers who remember to emit them. The replication log sees every committed change — making it the most dependable trigger for cache invalidation and live updates.

## Trade-offs

- **Mapping row changes to affected queries** is the hard part; naive approaches re-run too many queries.
- Load on Postgres from refetches must be controlled with caching and batching.
- Coupling to the database schema — internal tables become an implicit API for the real-time layer.

## Lessons for your systems

1. **CDC for real-time features:** Debezium (Postgres/MySQL) → Kafka → a push service that maps changes to subscribers (WebSocket/SSE in Spring).
2. **Same idea for caches:** invalidate Redis caches from CDC instead of in application code ([caching](#/concept/caching), [Facebook memcache](#/paper/memcache-fb)).
3. **GraphQL subscriptions** or simpler topic-based subscriptions (per project/document) for live UIs.
4. **Transform CDC events** into stable, versioned domain events before exposing them broadly (outbox pattern) to avoid schema coupling.
5. **Backpressure:** batch and debounce updates to clients during bursts.

> [!INTERVIEW]
> - *How would you build live-updating UIs over a relational database?* Subscriptions + CDC from the WAL/binlog + mapping changes to subscriptions + push over WebSockets/SSE.
> - *Why use the replication log instead of app events?* Completeness and ordering — every committed change appears exactly in commit order.
> - *What are the risks of CDC?* Schema coupling, volume, mapping changes to consumers; mitigate with outbox/transformations.
