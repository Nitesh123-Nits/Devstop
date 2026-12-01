---
tldr: Netflix rewrote Zuul, its edge gateway, from a blocking servlet model (one thread per connection) to an asynchronous, event-loop model on **Netty**. The expected big efficiency gain was modest for their CPU-bound filters, but async gave them cheap long-lived connections (push notifications, websockets) and resilience to slow backends. The cost was much harder debugging and a rewritten filter model — an honest look at when async is worth it.
---

## The context

**Zuul** is Netflix's front door: every request from devices to the Netflix API passes through it. Zuul runs **filters** for routing, authentication, request decoration, insights and resilience. Zuul 1 was built on the **servlet** model — each incoming connection was handled by a dedicated thread that blocked while waiting on the origin (backend) to respond.

Blocking is simple: one thread, one request, a readable stack trace. But each connection costs a thread (memory for its stack, context-switch overhead). When a backend gets slow, threads pile up waiting, and the gateway can run out of threads — a **slow origin** becomes a gateway outage. Long-lived connections (for push) are especially expensive.

## What changed in Zuul 2

Zuul 2 is built on **Netty**, which uses a small number of **event-loop threads** (roughly one per CPU core). Each event loop handles many connections. Nothing blocks: I/O operations register callbacks, and the loop moves to other work while waiting.

```mermaid
flowchart LR
    subgraph Z1["Zuul 1: blocking"]
      C1["conn"] --> T1["thread"] --> O1["origin (thread waits)"]
      C2["conn"] --> T2["thread"]
      C3["conn"] --> T3["thread"]
    end
    subgraph Z2["Zuul 2: async event loops"]
      CA["many conns"] --> EL["few event-loop threads<br/>(≈ CPU cores)"] --> OA["origins via callbacks"]
    end
```

The filter API changed to be asynchronous too: filters return observables/futures instead of values, and any blocking call inside a filter would stall the whole event loop — so all I/O in filters had to become non-blocking.

## The results — honestly

Netflix reported that for their workload the efficiency gain was **about 25% throughput improvement with a similar reduction in CPU**, not the dramatic multiples some expected. The reason: Zuul's work is largely **CPU-bound** (filters doing parsing, routing logic, encryption), and async mainly saves resources when work is **I/O-bound** with many idle connections.

The bigger wins were elsewhere:
- **Connection cost:** async connections are cheap, which made **push and websockets** at scale practical (Netflix's Zuul Push).
- **Resilience to slow origins:** a slow backend no longer exhausts threads; connection count grows instead, which is much cheaper.
- **Connection management** features: better control over pooling and retries at the edge.

## The costs

- **Debugging is harder:** stack traces in async code don't show the request's history. You can't just thread-dump to see what each request is doing.
- **Context propagation:** request state is no longer in thread-locals; logging, tracing and request context must be passed explicitly.
- **Rewriting filters and libraries:** every blocking client library (and every developer habit) needed attention. Netflix had to build tooling to detect blocking calls on event loops.

> [!TIP] When async pays off
> Async/non-blocking shines when you have many concurrent connections that spend most of their time waiting (gateways, push, chat, proxies). For CPU-bound request processing, it mostly adds complexity.

## Lessons for your systems

1. **Measure where time goes** before choosing reactive. If your service is CPU-bound or uses blocking JDBC, WebFlux won't make it much faster.
2. **Never block an event loop.** In Spring WebFlux/Netty, a blocking JDBC call or `Thread.sleep` on an event-loop thread stalls every connection on it. Offload with `publishOn(Schedulers.boundedElastic())`.
3. **Java 21 virtual threads** give much of async's connection cheapness while keeping blocking-style code and readable stack traces — the trade-off Netflix faced is very different today.
4. **Spring Cloud Gateway** is Netty-based for the same reasons as Zuul 2.

> [!INTERVIEW]
> - *Thread-per-request vs event loop?* Simplicity and stack traces vs cheap connections and resilience to slow I/O.
> - *When would you choose WebFlux over MVC + virtual threads?* Streaming/backpressure-heavy workloads or an existing reactive stack; otherwise virtual threads are simpler.
> - *Why did Netflix see only modest gains?* Filters were CPU-bound; async helps I/O-bound waiting.
