---
tldr: Dapper is Google's distributed tracing system. It models each request as a **trace** — a tree of **spans** linked by trace and parent IDs — propagated automatically through a few shared libraries (RPC, threading, control flow), so application developers don't have to instrument anything. **Sampling** keeps overhead negligible, and an out-of-band collection pipeline stores traces in Bigtable. It is the direct ancestor of Zipkin, Jaeger and OpenTelemetry.
---

## Why this paper exists

A single Google web search touches **thousands of machines** and many services, written by different teams in different languages. When a search was slow, engineers couldn't tell which service caused it. Logs on each machine showed only local fragments; nobody could see the whole request.

Google needed a tool that was:

- **Ubiquitous:** if even small parts of the system aren't traced, the picture has holes.
- **Low overhead:** production services wouldn't accept a measurable slowdown.
- **Application-transparent:** relying on every developer to add instrumentation would never achieve ubiquity.
- **Always on:** problems are often hard to reproduce, so tracing must run continuously.

## The trace model

```mermaid
flowchart TB
    A["Span A — frontend request<br/>trace_id=T, span_id=1, parent=none"] --> B["Span B — RPC to service B<br/>span_id=2, parent=1"]
    A --> C["Span C — RPC to service C<br/>span_id=3, parent=1"]
    C --> D["Span D — call to service D<br/>span_id=4, parent=3"]
    C --> E["Span E — call to service E<br/>span_id=5, parent=3"]
```

- A **trace** is a tree of spans for one request, sharing a **trace ID**.
- A **span** is a unit of work with a name, start/end timestamps, a span ID and a **parent span ID**. Spans record client/server send and receive events.
- **Annotations:** developers can optionally attach timestamped notes or key-value data to spans.

Note: Dapper records span start/end on each machine's own clock, so clock skew exists between hosts — but the client-send/server-receive ordering within an RPC bounds it.

## How instrumentation is transparent

Google's services shared a small set of libraries, so instrumenting just those gave near-complete coverage:

1. **Thread-local trace context** is attached when a thread handles traced work.
2. **Callbacks and thread pools** carry the trace context when work is deferred or moved between threads.
3. **The RPC framework** propagates trace and span IDs in every outgoing request and creates spans automatically.

That's why application developers usually didn't change code at all.

## Sampling

Tracing every request in high-throughput services would cost too much. Dapper samples — originally **1 in 1024** traces. Because the sampling decision is made at the root and propagated, a trace is either fully recorded or not at all. For high-volume services this still gives plenty of data for analysis. Low-traffic services can use higher sampling rates; the paper describes **adaptive sampling** parametrised by desired traces per unit time.

A second sampling stage happens at collection, to control the volume written to storage.

## The collection pipeline

1. Spans are written to **local log files** on each host.
2. **Dapper daemons** pull them and send them to collectors.
3. Collectors write each trace as a **row in Bigtable** (trace ID as the row key, spans as columns).

This is **out-of-band**: trace data never travels inside the request path, so a slow collector can't slow production traffic. Median latency from span creation to availability in the repository was under 15 seconds, with a long tail.

Overhead reported: span creation costs on the order of hundreds of nanoseconds; the daemon used a tiny fraction of CPU; with low sampling rates the latency and throughput impact on real services was within noise.

## How Google used it

- **Performance debugging:** the Ads Review team used it to find unnecessary serial RPCs and long tail latencies during a rewrite.
- **Understanding dependencies:** which services a given service actually calls, to plan migrations.
- **Network and shared-service usage:** attributing load on shared storage (Bigtable/GFS) to specific callers.
- **Layered and long-tail latency:** finding where time goes in fan-out requests.
- **Exception monitoring:** correlating errors with traces.

Limitations noted: batching and coalescing can blur attribution to individual requests; tracing batch workloads is awkward; kernel-level events aren't captured; finding the "root cause" still needs human judgement.

## Design trade-offs

| Decision | Gain | Cost |
|---|---|---|
| Instrument shared libraries only | Ubiquity, no developer effort | Requires a homogeneous stack |
| Head-based sampling | Negligible overhead | Rare errors may be missed |
| Out-of-band collection | No impact on request path | Seconds of delay before traces appear |
| Bigtable storage | Scales to huge volumes | Ad-hoc querying needs extra tooling |

Modern systems added **tail-based sampling** (decide after the trace finishes, keeping all errors and slow traces) to address the missed-rare-events problem.

## What it changed

- **Zipkin** (Twitter, 2012) was built from the paper; **Jaeger** (Uber) followed; **OpenTracing** and **OpenCensus** merged into **OpenTelemetry**.
- The W3C **Trace Context** standard (`traceparent` header) formalised Dapper's ID propagation across vendors.
- Tracing joined logs and metrics as the third pillar of observability.

## In your stack

- **Micrometer Tracing** (Spring Boot 3) or the **OpenTelemetry Java agent** auto-instruments Spring MVC/WebFlux, RestTemplate/WebClient, Kafka clients and JDBC — Dapper's "instrument the shared libraries" principle.
- **Thread hops break traces:** `@Async`, custom `ExecutorService`s and `CompletableFuture` need context propagation (context-propagation library or wrapped executors) — exactly Dapper's callback problem.
- For **Kafka**, trace context travels in record headers; consumers continue the trace as a child or link.
- Put the **trace ID in every log line** (MDC) so Loki/ELK logs join with Tempo/Jaeger traces.
- Choose sampling consciously: 100% in dev, low head-based rates or tail-based sampling in the OTel Collector in production.

> [!INTERVIEW]
> - *How does a trace ID survive across services?* Propagated in headers (W3C `traceparent`) by instrumented clients and servers.
> - *Head vs tail sampling?* Head: decided at the start, cheap, may miss errors. Tail: decided at the end in a collector, keeps interesting traces, needs buffering.
> - *Why do traces break with @Async?* Thread-local context isn't copied to the new thread unless you propagate it.

## Key takeaways

1. A request is a tree of spans tied together by propagated IDs.
2. Instrument shared infrastructure, not every application.
3. Sampling makes always-on tracing affordable.
4. Collect out of band so observability can't hurt production.
5. Traces are most powerful joined with logs and metrics.
