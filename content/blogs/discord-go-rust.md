---
tldr: Discord's **Read States** service — which tracks which channels and messages each user has read — showed latency spikes every couple of minutes in its Go implementation. The cause was Go's garbage collector, which forced a collection at least every two minutes and scanned a huge in-memory LRU cache. Rewriting the service in **Rust** removed GC pauses entirely and improved latency, CPU and memory. The post is a clear case study of when runtime choice matters.
---

## The service

Read States is on the hot path: every time you connect, send a message or read a channel, Discord updates or reads your read state (last message read, mention counts) for each channel. That means a very high rate of small reads and writes across millions of users.

The Go service kept an **LRU cache** of read states in memory (millions of entries), with writes flushed to Cassandra.

## The problem: periodic latency spikes

Monitoring showed large latency and CPU spikes on a regular cadence of roughly **two minutes**. The team found:

- The Go runtime of that era **forced a garbage collection at least every 2 minutes**, even if little garbage had been produced.
- Each GC had to **scan the entire live heap** — the huge LRU cache — even though most of it was long-lived and rarely changed.
- Tuning helped little. Shrinking the cache reduced GC cost but increased cache misses and database load.

```mermaid
flowchart LR
    G["Go service: large LRU cache in heap"] --> GC["Forced GC every ~2 min<br/>scans whole heap"]
    GC --> S["Latency + CPU spikes"]
    R["Rust service: same LRU, no GC"] --> F["Memory freed deterministically<br/>when entries are evicted"]
    F --> FL["Flat latency"]
```

## Why Rust

- **No garbage collector:** memory is freed when values go out of scope (ownership). Evicting an LRU entry frees it immediately — no periodic heap scans.
- **Performance** comparable to C/C++, with **memory safety** enforced at compile time.
- Discord already used Rust elsewhere, and the async ecosystem (**Tokio**) had matured enough for a networked service.

They rewrote the service with the same design (LRU cache + Cassandra), using Rust's async/await support as it stabilised.

## Results reported

- The Rust version **removed the periodic spikes**; latency, CPU and memory were all better than even the tuned Go version.
- Average and tail latencies improved substantially (the post shows microsecond-level average response times and much lower max latency).
- With headroom freed, they **increased the cache capacity**, further cutting database reads.
- They noted Rust's type system and compile-time checks reduced classes of bugs, and that the rewrite was smaller in effort than feared.

> [!TIP] GC cost scales with live heap, not garbage
> A collector that must scan everything live pays for big caches every cycle. Large long-lived in-memory datasets are where GC runtimes struggle most.

## Balanced perspective

This doesn't mean "Go is slow" — later Go versions changed GC behaviour, and most services never hit this. It means: for a latency-critical service holding a **large, long-lived in-memory dataset**, a GC-free runtime can be the right tool. Discord later used Rust for its [data services in front of ScyllaDB](#/blog/discord-trillions).

## Lessons for your systems (JVM edition)

1. **Big heaps of long-lived objects** stress any GC. In Java, consider **ZGC** or **Shenandoah** (sub-millisecond pauses), generational ZGC (Java 21+), or moving large caches **off-heap** (Chronicle Map, Caffeine with weights + Redis, or an external cache).
2. **Measure GC** — pause times, allocation rate, heap after GC — with JFR and GC logs before rewriting anything.
3. **Correlate latency spikes with periodic events** (GC, cron, compaction, cache refresh).
4. **Rewrite narrowly:** a single hot service with a clear interface is a reasonable candidate for a language change; a whole platform rarely is.

> [!INTERVIEW]
> - *Why did Go's GC cause spikes for Discord?* Forced periodic GC scanning a very large live heap (LRU cache).
> - *How would you handle a large in-memory cache in Java?* Low-pause GC (ZGC), off-heap storage, size limits, or an external cache.
> - *When is a language rewrite justified?* Measurable bottleneck intrinsic to the runtime, narrow scope, clear interface, strong tests.
