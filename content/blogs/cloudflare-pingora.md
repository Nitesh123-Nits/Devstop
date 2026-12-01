---
tldr: Cloudflare outgrew NGINX as the proxy that connects its network to origin servers. NGINX's **process-per-worker** model meant connections couldn't be shared across workers, causing poor connection reuse and uneven load; extending it in C and Lua was painful and unsafe. They built **Pingora**, a multi-threaded proxy framework in **Rust**, which now handles over a trillion requests a day with about **70% less CPU** and **67% less memory** than the old service, and much better connection reuse. It was later open-sourced.
---

## The problem

Cloudflare used NGINX (with customisations) as the proxy between its edge and customer origin servers. At Cloudflare's scale, NGINX's architecture became the limiting factor:

**1. Worker isolation hurts connection reuse.** NGINX runs multiple **worker processes**, each with its own connection pool. A request handled by worker A can't reuse an open connection to the origin held by worker B. With many workers per server, Cloudflare had to open far more new TCP+TLS connections to origins than necessary — adding latency (handshakes) and load on customers' servers.

**2. Load imbalance.** Requests pinned to a worker can't be balanced across cores well; some workers became hot while others idled, hurting tail latency.

**3. Hard to extend.** Adding features required C modules or Lua scripts — limited, hard to make safe, and constrained by NGINX's request-processing phases.

**4. Memory safety.** C code means risk of memory-safety bugs at internet scale.

## What they built

Instead of forking NGINX further or adopting another proxy, Cloudflare built **Pingora** from scratch in **Rust**:

- **Multi-threaded, not multi-process:** a work-stealing async runtime (Tokio) schedules tasks across threads, so load balances naturally across cores.
- **Shared connection pool** across all threads → much better connection reuse to origins.
- **Memory safety** by default from Rust, with performance comparable to C.
- A **programmable framework**: request lifecycle hooks (filters/callbacks) in Rust, so product teams can add logic safely.
- Full HTTP/1 and HTTP/2 support end to end, gRPC and websocket proxying.

```mermaid
flowchart LR
    subgraph NGINX["NGINX: process per worker"]
      W1["worker 1<br/>own pool"] --> O1["origin conns"]
      W2["worker 2<br/>own pool"] --> O2["origin conns"]
    end
    subgraph Pingora["Pingora: threads + shared pool"]
      T["threads (work stealing)"] --> SP["one shared connection pool"] --> OP["origins"]
    end
```

## Results reported

- New connections per second to origins dropped to roughly a third for one major customer; connection reuse ratio rose from about **87.1% to 99.92%**.
- Median **TTFB** (time to first byte) improved by about **5 ms** and p95 by about **80 ms**, mostly from fewer handshakes.
- **~70% less CPU** and **~67% less memory** than the previous service at the same traffic.
- Easier, safer feature development; crashes caused by Pingora's own code were extremely rare (the few they hit were mostly kernel or hardware issues).

> [!TIP] Architecture beats micro-optimisation
> The biggest gain wasn't faster code per request — it was a model where connections and work are shared across cores. Choosing the right concurrency model dwarfs tuning inside a wrong one.

## Lessons for your systems

1. **Connection reuse matters enormously:** TLS handshakes cost round trips and CPU. In Java, configure HTTP client pools (Apache HttpClient, Reactor Netty, OkHttp) properly and reuse clients — never create a `RestTemplate`/`WebClient` connection pool per request.
2. **Keep-alive to downstreams** and HTTP/2 multiplexing reduce latency and load.
3. **Work stealing** schedulers (Java's `ForkJoinPool`, Tokio) balance uneven workloads better than static assignment.
4. **Memory-safe languages** for internet-facing infrastructure reduce whole classes of vulnerabilities.
5. Build vs buy: they built because their scale and needs were unusual. Most teams should use Envoy, NGINX or Spring Cloud Gateway.

> [!INTERVIEW]
> - *Why does connection pooling improve latency?* Avoids TCP and TLS handshakes per request.
> - *Process-per-worker vs multi-threaded proxies?* Isolation and simplicity vs shared resources and better load balancing.
> - *When would you build your own proxy?* Rarely — only when off-the-shelf architecture is the bottleneck at your scale.
