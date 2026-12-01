---
tldr: Shopify's core is one of the largest Ruby on Rails monoliths in the world. Rather than splitting it into microservices, they chose a **modular monolith**: reorganise code by business domain into **components** with explicit public APIs and enforced boundaries, while keeping one codebase and one deployment. They later built **Packwerk** to check dependency rules statically. It's the most influential case for "fix your modules before you split your services".
---

## The problem

Shopify's monolith grew for over a decade with hundreds of developers committing daily. Code was organised the Rails way — by technical layer (models, views, controllers) — not by business domain. Consequences:

- **Changes rippled unpredictably:** touching one area broke something unrelated.
- **Onboarding was hard:** new developers had to understand huge parts of the system to make a change.
- **Ownership was unclear:** who owns the orders code spread across hundreds of files?
- **Tests and CI were slow and flaky.**

## Why not microservices?

The post lays out the trade-offs fairly:

**Monolith advantages:** one repository and one deployment, easy end-to-end testing, simple infrastructure, no network calls between components, data in one database (transactions just work), easy refactoring across the codebase.

**Microservice costs:** distributed-systems complexity (network failures, latency, eventual consistency), operational overhead per service, harder debugging across services, and the risk that you **draw the boundaries wrong** — and then wrong boundaries are frozen behind network APIs and are very expensive to change.

Shopify concluded the real problem was **lack of boundaries**, not the deployment unit. A modular monolith addresses boundaries directly while keeping the monolith's advantages.

```mermaid
flowchart LR
    subgraph Before["Before: organised by layer"]
      M["models/"] --- V["views/"] --- C["controllers/"]
    end
    subgraph After["After: organised by domain (components)"]
      O["Orders<br/>public API"] --> B["Billing<br/>public API"]
      O --> I["Inventory<br/>public API"]
      S["Shipping<br/>public API"] --> O
    end
```

## How they did it

1. **Reorganise by domain.** They catalogued the code and identified around 37 components (domains such as orders, billing, taxes, shipping). Every file was assigned to a component — initially just by moving files into component folders, without changing behaviour.
2. **Define public interfaces.** Each component exposes an explicit API; other components should only call that, never reach into internals or another component's database tables directly.
3. **Enforce boundaries.** They built tooling (initially **Wedge**, which traced calls at runtime to measure boundary violations) to track how well each component isolated itself, and later released **Packwerk** (2020), a static analysis tool that checks **dependency** and **privacy** rules between packages in CI.
4. **Make dependencies acyclic.** Components declare what they depend on; cycles are flagged and broken over time, often with events or inversion of control.

## Results and later reflections

Shopify reported clearer ownership and easier reasoning about domains. In a 2020 follow-up ("Under Deconstruction"), they were candid: enforcing boundaries everywhere was a long journey, Packwerk violations needed managing as technical debt, and some strictness (privacy checks) created friction. The core idea — modularity first — held up, and Shopify still runs a modular monolith at enormous scale (alongside some separate services where they truly make sense).

> [!TIP] Boundaries first, network later
> If you can't keep two modules decoupled inside one codebase, putting a network between them won't decouple them — it'll just make the coupling slower and more fragile.

## Lessons for your systems

1. **Package by feature/domain**, not by layer: `com.app.orders.{api,internal}` instead of `controller/service/repository` at the top level.
2. **Enforce module boundaries** in Java with **Spring Modulith** (verifies module dependencies, supports application events between modules), **ArchUnit** tests, or Java Platform Module System.
3. **Communicate between modules via interfaces or domain events**; events let you later extract a module into a service with Kafka in between.
4. **One database, separate schemas or table ownership** per module, so extraction later is possible.
5. Extract a service only when a module needs **independent scaling, deployment cadence or team autonomy**.

> [!INTERVIEW]
> - *Microservices or monolith for a new product?* Start with a modular monolith unless you have clear, stable boundaries and many teams; explain the trade-offs.
> - *How do you enforce boundaries in a monolith?* Package structure, public APIs, ArchUnit/Spring Modulith/Packwerk-style checks in CI.
> - *How do you extract a service later?* Strangler fig: route calls through the module API, replace its implementation with a remote client, migrate data.
