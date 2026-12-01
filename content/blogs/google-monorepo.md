---
tldr: Google keeps the vast majority of its code — billions of lines, tens of thousands of engineers, tens of thousands of commits a day — in a **single repository** served by a custom system called **Piper**, with trunk-based development, a cloud-based workspace client (**CitC**), automated presubmit testing and code review. The monorepo enables unified versioning, atomic cross-project changes, easy code reuse and large-scale refactoring — at the cost of heavy investment in tooling.
---

## The scale (as of the 2016 article)

The article (Potvin and Levenberg, *Communications of the ACM*, 2016) reported that Google's repository contained roughly:

- **1 billion files** and **2 billion lines of code** across about 9 million source files.
- **35 million commits** of history.
- About **86 TB** of data.
- Around **40,000 commits per workday**, with a large share made by automated systems.
- More than **25,000 engineers** contributing.

## How it works

**Piper** is Google's custom version-control system, built on Google infrastructure (originally Bigtable, later Spanner) and replicated across data centres with Paxos for consistency. It replaced a single Perforce server that couldn't scale further.

**Clients in the Cloud (CitC):** engineers don't clone the repository. CitC presents a virtual file system where the whole repo is visible but only **files the engineer changes** are stored in their workspace; everything else is fetched on demand. Workspaces are accessible from any machine.

**Trunk-based development:** nearly all work happens at head of a single trunk. Long-lived branches are rare (mainly for releases). New or risky code paths are hidden behind **flags** rather than branches.

**Code review and ownership:** every change is reviewed (in a tool called Critique). Directories have **OWNERS** files; owners must approve changes in their area. Changes run through extensive **presubmit** checks and automated tests (TAP).

**Build system:** **Blaze** (open-sourced as **Bazel**) builds only what's needed using declared dependencies, with distributed caching and execution — essential when any change could theoretically affect anything.

```mermaid
flowchart LR
    Eng["Engineer (CitC workspace)"] --> Change["Change"]
    Change --> Review["Critique review<br/>+ OWNERS approval"]
    Review --> Pre["Presubmit tests (TAP)"]
    Pre --> Piper[("Piper trunk")]
    Piper --> Blaze["Blaze/Bazel builds<br/>only affected targets"]
    Rosie["Rosie: large-scale<br/>automated changes"] --> Review
```

## Advantages argued

- **Unified versioning, one source of truth:** no confusion about which version of a library is in use; no "diamond dependency" problems between internal libraries.
- **Extensive code sharing and reuse.**
- **Atomic changes:** a single commit can update a library and all its callers.
- **Large-scale refactoring:** tools like **Rosie** split massive automated changes into reviewable shards; **ClangMR** applies refactorings across the codebase.
- **Collaboration across teams** and code visibility for everyone.
- **Simplified dependency management** — no internal version negotiation.

## Costs and trade-offs

- **Tooling investment** is enormous: VCS, build system, code search, review and testing infrastructure must all scale.
- **Codebase complexity:** easy to add dependencies on things you shouldn't; Google uses **visibility** rules in the build system to restrict who can depend on what.
- **Unnecessary dependencies** and **code health** require ongoing effort.
- **Discoverability of good code** vs. outdated code requires investment in code search and documentation.

Google acknowledged the model works because of these investments and isn't automatically right for everyone; other large companies (Meta, Microsoft for some products, Uber) adopted monorepos with their own tooling, while many others use polyrepos successfully.

> [!TIP] The monorepo is a culture, not a folder
> The benefits come from trunk-based development, strong code review, automated testing and builds that know exact dependencies. Without those, a monorepo is just a very large repository.

## Lessons for your systems

1. **Monorepo for a small set of related services** (e.g. a team's Spring Boot microservices + shared libraries) can make atomic changes and consistent versions easy. Use **Gradle** composite builds or **Maven** multi-module builds, and consider Bazel/Nx/Gradle build caching as it grows.
2. **Polyrepo** works well with strong API contracts and independent release cycles; the cost is version drift and cross-repo changes.
3. **Trunk-based development + feature flags** reduces merge pain whatever your repo layout.
4. **CODEOWNERS** files on GitHub/GitLab mirror Google's OWNERS model.
5. **Build only what changed**: affected-module detection in CI saves huge time.

> [!INTERVIEW]
> - *Monorepo vs polyrepo?* Atomic changes and unified versions vs autonomy and smaller tooling needs; discuss build tooling and CI scale.
> - *What is trunk-based development?* Short-lived branches merged to main frequently, unfinished work behind flags.
> - *How does Bazel avoid rebuilding everything?* Explicit dependency graph, hermetic builds, content-based caching.
