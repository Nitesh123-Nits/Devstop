---
tldr: Airbnb's Ruby on Rails monolith ("Monorail") slowed down hundreds of engineers with long deploys and tangled ownership. They migrated toward **service-oriented architecture**, with standardised service building blocks: **Thrift IDL** for APIs, a common **service framework** with built-in observability and resilience, clear service categories (data services, derived data services, middle tier, presentation), and strict rules such as "each service owns its data". It's a pragmatic playbook for decomposing a monolith.
---

## The problem

Airbnb was built on a Rails monolith. As engineering grew past hundreds of developers:

- **Deploys** became slow and risky; many changes queued up in each release.
- **Ownership** was unclear; changes in one area broke another.
- **Build and test times** grew.
- Teams couldn't scale independently.

Around 2017–2018, Airbnb committed to moving core functionality into services, with the monolith gradually shrinking.

## Service design principles

The post outlines tenets Airbnb used:

1. **Services own their data**, both reads and writes. No other service touches its tables directly. Data is shared via APIs or events.
2. **Services address a specific concern** with clear boundaries; avoid "god services".
3. **Data mutations publish standard events** so others can react without coupling.
4. **Build for production** from day one: observability, alerting and resilience built in.

## Service categories

```mermaid
flowchart TB
    P["Presentation services<br/>assemble data for clients (web, mobile)"] --> M["Middle-tier services<br/>business logic spanning entities"]
    M --> D["Derived data services<br/>compute/aggregate from data services"]
    M --> DS["Data services<br/>own entities, CRUD + validation"]
    D --> DS
```

- **Data services** are the bottom layer: they own an entity (listings, users, reservations), provide CRUD and validation, and are the only access path to that data.
- **Derived data services** read from data services to compute higher-level information (e.g. pricing signals).
- **Middle-tier services** hold larger business logic that doesn't belong in a single data service.
- **Presentation services** aggregate data for a specific client or product surface (similar to BFFs).

Dependencies point downward, avoiding cycles.

## Standard building blocks

To make services cheap and consistent, Airbnb built shared infrastructure:

- **Thrift IDL** for API definitions, with code generation for clients and servers in multiple languages (Java and others), enforcing typed contracts and backward-compatibility checks.
- A **standard service framework** (Java-based) providing: request context propagation, metrics, tracing, logging, rate limiting, retries and timeouts, circuit breaking and authentication by default.
- **API Framework** conventions for consistent request/response metadata and error handling.
- Tooling for **service creation**, deployment and dashboards so a new service is production-ready quickly.

## Migration approach

- New features go into services; existing functionality migrates gradually.
- The monolith calls services through generated clients; traffic shifts incrementally.
- **Shadow traffic and comparison** checks validate new services against monolith behaviour before switching.
- Data ownership is moved carefully: dual reads/writes and backfills when a service takes over a table.

> [!TIP] Make the right thing the easy thing
> A migration to services succeeds when creating a well-behaved service (typed API, metrics, tracing, retries, auth) is a template away. Otherwise every team reinvents the hard parts — badly.

## Lessons for your systems

1. **One service, one datastore owner** — never share tables between Spring Boot services.
2. **Typed contracts:** OpenAPI or gRPC/protobuf with generated clients and compatibility checks in CI.
3. **Service template/starter:** a company Spring Boot starter with Micrometer, OpenTelemetry, structured logging, Resilience4j defaults and security.
4. **Layer services** to avoid cycles: data → derived → orchestration → BFF.
5. **Strangler fig:** route functionality piece by piece from the monolith to services, verifying with shadow traffic.

> [!INTERVIEW]
> - *How would you break a monolith into services?* Identify domains, carve data ownership, strangler fig routing, shadow traffic, standard platform tooling.
> - *Why should services own their data?* Independent evolution and deployment; shared tables create hidden coupling.
> - *What belongs in a service chassis/template?* Observability, resilience, security, config, health checks.
