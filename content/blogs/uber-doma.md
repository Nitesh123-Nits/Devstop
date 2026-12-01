---
tldr: By 2020 Uber had around **2,200 critical microservices**, and their sheer number made changes slow, ownership blurry and debugging painful. **DOMA** (Domain-Oriented Microservice Architecture) groups services into **domains**, domains into **layers**, puts a single **gateway** in front of each domain, and adds **extensions** so other teams can plug logic in without modifying the core. It's microservices with the structure of a well-designed monolith.
---

## The problem

Uber went all-in on microservices from around 2012–2013. Small, independently deployable services let hundreds of teams move fast. But at thousands of services:

- A simple feature could require **changes across many services** owned by different teams.
- Understanding a request path meant tracing through dozens of services — debugging became archaeology.
- **Ownership** of shared concerns was unclear.
- Services reached into each other's internals, creating tight coupling between nominally independent pieces.

Uber described the result as a complex web of dependencies — microservices gave independence of deployment but not independence of change.

## The DOMA model

DOMA borrows from **Domain-Driven Design**, **Clean Architecture** and service-oriented architecture.

```mermaid
flowchart TB
    Edge["Edge layer — exposes functionality externally (mobile, web)"]
    Presentation["Presentation layer — consumer-facing features"]
    Product["Product layer — Uber-specific business functionality (e.g. Rides, Eats)"]
    Business["Business layer — logic shared across Uber products"]
    Infra["Infrastructure layer — functionality any company could use (storage, networking)"]
    Edge --> Presentation --> Product --> Business --> Infra
```

**1. Domains.** A domain is a collection of related microservices tied to a logical grouping of functionality (e.g. a "maps" domain or a "rider" domain). Instead of reasoning about 2,200 services, you reason about roughly 70 domains.

**2. Layers.** Domains live in layers, and **a layer may only depend on layers below it**. This controls blast radius: infrastructure has many dependents and must be extremely stable; product and presentation layers change often with few dependents.

**3. Gateways.** Each domain exposes a **single entry point** — a gateway API. Callers outside the domain talk only to the gateway, never to individual internal services. Internals can be refactored, split or merged freely without upstream changes. It's encapsulation, at the service level.

**4. Extensions.** To add functionality to a domain without modifying it, teams use extension points:
- **Logic extensions** — a plugin/provider interface the domain calls (e.g. a product team adds a rule to the driver-onboarding flow without the core team changing code).
- **Data extensions** — attach arbitrary extra data to a domain's core entities (using protobuf `Any`-like fields) so other teams can store their context without changing the core schema.

> [!TIP] Microservices need modules too
> Most of DOMA is just good modular design — encapsulation, layering, dependency rules, plugin points — applied to services instead of classes and packages.

## Results reported

Uber described benefits including much simpler onboarding of new product lines onto the platform, fewer services to touch per feature, faster integration of new teams and features (they cited cutting the time to integrate a new feature significantly), and clearer ownership.

## Advice from the post

- Don't adopt DOMA if you're a small company — the overhead isn't worth it until microservice sprawl is a real problem. A startup might start with a monolith; a mid-size company might just need a few domains.
- Migrate incrementally: define domains and gateways for new work first.

## Lessons for your systems

1. **Group services into bounded contexts** and publish one API per context. In Spring, that's a BFF or façade service per domain, or a modular monolith with clear modules.
2. **Enforce dependency direction**: core/shared domains must not depend on product-specific ones. (In code, ArchUnit tests can enforce layering.)
3. **Extension points beat forks**: a strategy interface or event hook lets other teams customise behaviour without editing your service.
4. **Don't expose internal services** across domain boundaries — it locks in your internal structure.
5. If your org has 15 services and 3 teams, you probably need modules, not more services.

> [!INTERVIEW]
> - *How do you manage microservice sprawl?* Domains/bounded contexts, layered dependencies, gateways per domain, platform ownership.
> - *What's an anti-corruption layer or gateway for?* Encapsulating a domain so internals can change without breaking callers.
> - *When is a modular monolith better?* Small teams, unclear boundaries, low need for independent scaling.
