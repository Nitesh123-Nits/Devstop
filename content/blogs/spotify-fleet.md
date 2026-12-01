---
tldr: With thousands of components across thousands of repositories, keeping dependencies, configs and security patches up to date was slow, manual toil for every squad. Spotify shifted to a **fleet-first mindset**: platform teams make changes **across the whole fleet automatically** — opening (and often auto-merging) pull requests for library upgrades, config migrations and fixes — backed by standardised builds, good tests and a catalog of who owns what. It turned months-long migrations into days.
---

## The problem

Spotify's autonomous squads own many components (backend services, data pipelines, web apps). Each team managing its own upgrades meant:

- **Slow migrations:** moving everyone to a new library version, Java version or build plugin took months or years of chasing teams.
- **Security exposure:** when a critical vulnerability appeared, patching every affected component was a huge coordination effort. (The 2021 Log4Shell vulnerability was a test case for the whole industry.)
- **Toil:** engineers spent time on maintenance rather than features.
- **Drift:** components diverged in versions and configurations, making shared tooling harder.

## Fleet Management

Instead of asking teams to make changes, platform teams make the change **for the fleet**:

```mermaid
flowchart LR
    Ch["Change definition<br/>(e.g. bump library X to 2.5, migrate config)"] --> FS["Fleet automation<br/>finds affected repos via catalog"]
    FS --> PR["Automated PRs across repos"]
    PR --> CI["CI: build + tests per repo"]
    CI -->|"green + policy allows"| AM["Auto-merge + deploy"]
    CI -->|"red"| Own["Owning squad notified"]
```

Key ingredients described by Spotify:
- **Automated dependency updates** across repositories (in the spirit of Dependabot/Renovate, but fleet-wide and centrally managed), including **auto-merge** when builds and tests pass.
- **Fleet-wide refactoring tools** to apply code and config transformations at scale (e.g. API migrations, build configuration changes).
- **A software catalog** ([Backstage](#/blog/spotify-backstage)) mapping components to owners and metadata, so changes target the right repos and failures reach the right people.
- **Standardisation ("golden paths"):** shared build tooling and base libraries make automated changes predictable — the more uniform the fleet, the more can be automated.
- **Trust through testing:** auto-merge only works when components have reliable CI; fleet management created a strong incentive for test coverage.

Spotify reported that with fleet tooling, widespread changes (including urgent security patches) reached most of the fleet very quickly, and that the large majority of automated PRs were merged without human intervention.

> [!TIP] Treat the fleet as one system
> When changes are made centrally and verified by CI, the cost of an upgrade stops scaling with the number of repositories. Standardisation is what makes that automation possible.

## Trade-offs

- Requires **high-quality CI** in every repo; flaky tests block automation.
- **Cultural shift:** squads must accept changes landing in their repos automatically.
- Not every change is automatable; complex migrations still need humans.

## Lessons for your systems

1. **Renovate/Dependabot with auto-merge** for patch and minor upgrades on services with good tests.
2. **Shared BOMs and parent POMs / Gradle platforms** so a version bump in one place propagates (Spring Boot's dependency management is a model).
3. **Large-scale change tooling:** OpenRewrite recipes (e.g. Spring Boot 2 → 3 migration, Java version upgrades) applied across repos.
4. **Ownership catalog** so automation knows who to notify.
5. **Measure time-to-patch** for critical CVEs across all services.

> [!INTERVIEW]
> - *How would you patch a critical vulnerability across hundreds of services quickly?* Inventory/SBOM, automated PRs, CI verification, auto-merge, progressive deploys, tracking.
> - *What enables safe automated upgrades?* Standardised builds, reliable tests, ownership metadata, canary deploys.
> - *Monorepo vs polyrepo for fleet changes?* Atomic changes vs automation across repos ([Google monorepo](#/blog/google-monorepo)).
