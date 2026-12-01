---
tldr: Dropbox's desktop sync engine ("Sync Engine Classic") had grown over a decade into Python code that was hard to change and harder to test, with consistency bugs that were difficult to reproduce. They rewrote it as **Nucleus** in **Rust**, built around a clearer data model (three trees: remote, local and synced), a single-threaded control design for determinism, and a heavy investment in **randomised testing** that could reproduce any failure from a seed. A rare success story for a big rewrite — and a lesson in designing for testability.
---

## The problem

Sync is deceptively hard: files change on many devices and the server concurrently, networks drop, apps crash mid-operation, and file systems differ across OSes. The classic sync engine:

- Was written in **Python**, with years of accumulated special cases.
- Had a data model that made it hard to state what "in sync" meant, so invariants were implicit.
- Used concurrency in ways that made bugs **non-deterministic** and hard to reproduce.
- Was hard to test; many issues were only found in production across hundreds of millions of devices.

Dropbox decided incremental refactoring wouldn't fix the foundations and committed to a rewrite — while acknowledging rewrites are risky and explaining why they believed it was justified.

## The new design

**A clearer data model: three trees.**
- **Remote tree:** the latest state of the user's Dropbox on the server.
- **Local tree:** the last observed state of the files on disk.
- **Synced tree:** the last known state where local and remote were in sync — the **merge base**.

With a merge base, the engine can tell *who changed what*: if a file differs between local and synced, the user changed it locally; if remote differs from synced, it changed on the server. That enables a principled three-way merge (like Git), instead of guesswork.

```mermaid
flowchart LR
    R["Remote tree"] --> P["Planner<br/>three-way diff against Synced"]
    L["Local tree"] --> P
    S["Synced tree (merge base)"] --> P
    P --> Ops["Operations: upload, download,<br/>create, delete, move"]
    Ops --> R
    Ops --> L
    Ops --> S
```

**Determinism by design.** Nucleus runs its core logic on a **single control thread**, offloading I/O and hashing to worker pools. With the core deterministic, the same inputs always produce the same behaviour — essential for reproducing bugs.

**Rust.** Chosen for performance, memory safety and a strong type system that encodes invariants (e.g. distinguishing different kinds of paths and IDs at compile time). Dropbox noted Rust's type system caught classes of bugs before they shipped.

**Protocol changes** with the server to give stronger guarantees (e.g. unique identifiers for files and atomic moves), simplifying client logic.

## Testing: the real secret

Dropbox built extensive **randomised testing** frameworks:

- **CanopyCheck:** generates random initial trees and changes, runs the planner, and checks invariants (e.g. the engine converges to a consistent state, and doesn't delete data unexpectedly). When a failure is found, it **minimises** the test case to a small reproduction.
- **Trinity:** a more end-to-end framework that mocks the file system, network and time, running the whole engine under random schedules and injected failures (crashes, network errors, reordering), all driven by a **seed**. Any failing run can be replayed exactly from its seed.

They ran these tests continuously, generating many millions of random scenarios per night, which found bugs that traditional tests would never have exercised.

> [!TIP] Design for testability first
> Determinism (single control thread, mocked time and I/O) is what made seed-replayable randomised testing possible. Without it, the rewrite would have inherited the old system's unreproducible bugs.

## Results

Nucleus rolled out gradually to all users, replacing the classic engine. Dropbox reported major improvements in reliability (fewer sync bugs and support issues), performance, and team velocity in shipping changes to the sync engine.

## Lessons for your systems

1. **Make invariants explicit** in the data model (e.g. a merge base) instead of encoding them in branches of code.
2. **Isolate nondeterminism**: keep business logic pure and push I/O, time and randomness to the edges — then inject fakes in tests (e.g. `java.time.Clock` injection in Spring).
3. **Property-based testing** in Java with **jqwik** generates random inputs and shrinks failures, CanopyCheck-style.
4. **Deterministic simulation testing** (popularised by FoundationDB, later TigerBeetle) is the gold standard for distributed logic.
5. **Rewrites need a plan:** strong reasons, gradual rollout, side-by-side comparison, and a testing story better than the old system's.

> [!INTERVIEW]
> - *When is a rewrite justified?* When foundations block correctness or velocity and you can de-risk with incremental rollout and better testing.
> - *What's property-based testing?* Generating random inputs to check invariants, with automatic shrinking of failing cases.
> - *How do you make concurrent code testable?* Deterministic core, injected time/I/O, controllable schedulers, seed-based replay.
