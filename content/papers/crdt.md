---
tldr: CRDTs (Conflict-free Replicated Data Types) are data structures whose replicas can be updated **independently and concurrently, without coordination**, and are mathematically guaranteed to converge to the same state once they've seen the same updates. Shapiro et al. formalised two styles — **state-based** (merge is a join on a semilattice) and **operation-based** (concurrent operations commute) — giving **Strong Eventual Consistency** and a catalogue of counters, registers, sets, graphs and sequences.
---

## Why this paper exists

Eventual consistency (as in [Dynamo](#/paper/dynamo)) lets replicas accept writes during partitions, but leaves a hard problem: **what happens when they diverge?** Common answers — last-writer-wins, or pushing siblings to the application — either lose data silently or burden every developer with ad-hoc merge logic.

Shapiro, Preguiça, Baquero and Zawirski asked: can we design data types where **conflicts are impossible by construction**, so replicas always converge without consensus?

## Strong Eventual Consistency (SEC)

- **Eventual delivery:** every update eventually reaches every correct replica.
- **Convergence:** replicas that have received the same set of updates have **equivalent state** — immediately, with no extra conflict resolution or rollback.
- **Termination:** all operations terminate.

SEC is stronger than plain eventual consistency (which allows rollbacks and arbitrary resolution) but needs **no coordination**, so it remains available under partitions — sidestepping the CAP trade-off for data types that fit.

## Two styles

**State-based (CvRDT, convergent):** replicas periodically send their **whole state**; the receiver **merges** it with its own. If states form a **join-semilattice** — merge is **commutative, associative and idempotent**, and updates only move state "upward" — replicas converge regardless of message order, duplication or loss.

**Operation-based (CmRDT, commutative):** replicas broadcast **operations**; if all concurrent operations **commute**, applying them in any order gives the same result. Requires reliable causal delivery (each operation delivered exactly once, in causal order).

The paper shows the two are equivalent in power — each can emulate the other.

```mermaid
flowchart LR
    A["Replica A: +3"] -->|"send state"| M{"merge = max per replica"}
    B["Replica B: +5"] -->|"send state"| M
    M --> R["Both converge to total 8<br/>(G-Counter)"]
```

## The catalogue (simplified)

| Type | How it works | Notes |
|---|---|---|
| **G-Counter** | Vector of per-replica counts; increment your own entry; merge = element-wise max; value = sum | Grow-only |
| **PN-Counter** | Two G-Counters: increments P, decrements N; value = P − N | Supports decrement |
| **LWW-Register** | Value + timestamp; merge keeps the higher timestamp | Needs unique, ordered timestamps; concurrent writes lose one |
| **MV-Register** | Keeps all concurrent values (like Dynamo siblings) | App chooses later |
| **G-Set** | Add-only set; merge = union | No removal |
| **2P-Set** | Add set + remove (tombstone) set | An element can't be re-added after removal |
| **OR-Set (Observed-Remove)** | Each add gets a unique tag; remove deletes only observed tags | **Add wins** over concurrent remove; can re-add |
| **Graphs / sequences** | Built from sets and unique identifiers (e.g. RGA, WOOT, Treedoc) | Collaborative text editing |

> [!TIP] Design the merge, not the conflict handler
> If merge is commutative, associative and idempotent, then message reordering, duplicates and retries stop being problems. That's a design property you can test.

## Costs and limitations

- **Metadata growth:** tombstones and per-replica vectors grow; garbage collection needs some coordination (e.g. knowing all replicas have seen a removal).
- **Not every invariant fits:** "balance must never go below zero" or "username must be unique" needs coordination — CRDTs can't enforce global invariants on their own.
- **Semantics are opinionated:** add-wins vs remove-wins, LWW losing writes — the chosen semantics must match the product.

## What it changed

- **Riak** shipped CRDT data types (counters, sets, maps). **Redis Enterprise** active-active, **Azure Cosmos DB** multi-region writes, **Akka Distributed Data** and **AntidoteDB** use CRDTs.
- Collaborative editing libraries **Automerge** and **Yjs** brought CRDTs to local-first apps; [Figma](#/blog/figma-multiplayer) drew on CRDT ideas with a central server.
- Became the standard vocabulary for multi-leader, offline-first and geo-replicated designs.

## In your stack

- **Counters across regions** (likes, views): a PN-Counter or per-region counters summed on read — not a single row updated everywhere.
- **Shopping carts / tags / followers** in multi-region setups: OR-Set semantics (add-wins).
- **Idempotent Kafka consumers**: a merge function that is idempotent and commutative makes at-least-once delivery harmless.
- **Offline-first mobile sync**: client edits as CRDT operations merged on the server.
- Avoid CRDTs where you need strong invariants (money, inventory reservations) — use a single leader or a transaction there.

> [!INTERVIEW]
> - *What is a CRDT?* A replicated data type whose concurrent updates merge deterministically, guaranteeing convergence without coordination.
> - *State-based vs op-based?* Ship and merge states (needs semilattice merge) vs broadcast commuting operations (needs causal, exactly-once delivery).
> - *Why does an OR-Set allow re-adding while a 2P-Set doesn't?* OR-Set removes only the observed unique tags; a new add has a new tag.
> - *When can't you use CRDTs?* When you must enforce global invariants like non-negative balances or uniqueness.

## Key takeaways

1. Conflict-free means convergence is guaranteed by the data type's math.
2. Commutative, associative, idempotent merges tolerate reordering and duplication.
3. SEC gives availability under partitions without consensus.
4. Choose semantics (add-wins, LWW) deliberately; they encode product decisions.
5. Global invariants still require coordination.
