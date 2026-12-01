---
tldr: With thousands of microservices, data pipelines and websites owned by hundreds of autonomous squads, Spotify engineers struggled to find out what existed, who owned it and how to build things the "right" way. **Backstage** is an internal developer portal built around a **software catalog** (every component with owner and metadata), **software templates** (golden paths for new services) and **TechDocs** (docs-as-code), extended through **plugins**. Spotify open-sourced it in 2020; it's now a CNCF project and a cornerstone of platform engineering.
---

## The problem

Spotify's organisational model gives squads a lot of autonomy. Combined with microservices, that produced:

- **Fragmentation:** thousands of components with different tooling, docs scattered across wikis and READMEs.
- **Discoverability:** "Is there already a service that does X? Who owns this API? Where are its dashboards?"
- **Cognitive load:** engineers had to learn many tools (CI, deployment, monitoring, cloud consoles) to ship anything.
- **Slow onboarding:** Spotify reported that new engineers took a long time to become productive (a metric they tracked as time to the 10th pull request).

## What Backstage is

A single developer portal that unifies tooling and knowledge:

```mermaid
flowchart TB
    BS["Backstage portal"] --> Cat["Software Catalog<br/>services, websites, libraries, pipelines<br/>+ owner, lifecycle, dependencies"]
    BS --> Tpl["Software Templates<br/>golden paths to create new components"]
    BS --> Docs["TechDocs<br/>docs-as-code next to the source"]
    BS --> Plug["Plugins<br/>CI, Kubernetes, cost, monitoring, security…"]
```

### Software Catalog
Every component is registered with a small YAML descriptor (`catalog-info.yaml`) in its repository: name, type, **owner team**, lifecycle, system it belongs to, APIs provided/consumed. The catalog becomes the map of the whole ecosystem.

### Software Templates (golden paths)
Creating a new service starts from a template that scaffolds the repo with the approved stack — build config, CI pipeline, observability, security defaults — and registers it in the catalog. The "right way" becomes the easiest way.

### TechDocs
Documentation written in Markdown lives with the code and is rendered in Backstage, so docs are versioned and reviewed like code and are always findable from the component page.

### Plugins
Everything else — CI status, Kubernetes deployments, on-call, cloud cost, API specs, security scans — is a plugin showing information **in the context of the component**. Spotify ran many internal plugins built by infrastructure teams.

> [!TIP] Reduce cognitive load, don't remove autonomy
> Backstage doesn't force a single stack; it makes the paved road visible and easy, and gives every component an owner and a home.

## Results reported

Spotify described Backstage as the single entry point used by its engineers for their infrastructure, and reported large improvements in onboarding (cutting time-to-productivity substantially) and in discoverability. After open-sourcing, it was adopted by many companies and accepted into the **CNCF**.

## Lessons for your systems

1. **Ownership metadata** for every service (team, on-call, repo, dashboards, runbook) pays off immediately during incidents.
2. **Golden paths:** a Spring Boot service template with your standard starters, Dockerfile, Helm chart, CI and observability saves days per service and keeps the fleet consistent.
3. **Docs-as-code** next to the service, rendered centrally.
4. **Platform engineering** is product work: treat developers as customers and measure onboarding time and lead time.
5. You don't need Backstage on day one — a well-maintained service catalog spreadsheet plus templates gives much of the value — but at dozens of teams, a portal helps.

> [!INTERVIEW]
> - *What is platform engineering?* Building internal products (portals, golden paths, self-service infra) that reduce cognitive load for product teams.
> - *How do you manage microservice sprawl organisationally?* Ownership catalog, templates, standards via paved roads, scorecards.
> - *What's a golden path?* A supported, opinionated way to build and run a component, made easiest by tooling.
