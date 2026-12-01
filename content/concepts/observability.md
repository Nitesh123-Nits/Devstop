---
tldr: Observability is the ability to answer new questions about your system's behaviour from its outputs, without shipping new code. **Metrics** tell you *that* something is wrong (cheap, aggregated), **traces** tell you *where* (request paths across services), **logs** tell you *why* (detailed events). Tie them together with trace IDs, define **SLIs/SLOs**, use **RED** and **USE** methods, and control **cardinality** and **sampling** costs.
---

## The three signals

| Signal | Strength | Weakness | Tools |
|---|---|---|---|
| **Metrics** | Cheap, aggregated, great for alerting and trends | Lose per-request detail; cardinality limits | Prometheus, Micrometer, CloudWatch |
| **Traces** | End-to-end request path, latency breakdown across services | Sampling, instrumentation effort | OpenTelemetry, Tempo, Jaeger, Zipkin ([Dapper](#/paper/dapper)) |
| **Logs** | Rich context, arbitrary detail | Expensive at volume, hard to aggregate | Loki, ELK, CloudWatch Logs |

Newer additions: **continuous profiling** (Pyroscope, async-profiler) and **events/wide structured events** (one rich record per request).

```mermaid
flowchart LR
    App["Spring Boot app<br/>(Micrometer + OTel)"] -->|"metrics"| P["Prometheus"]
    App -->|"traces (OTLP)"| C["OTel Collector"] --> T["Tempo / Jaeger"]
    App -->|"JSON logs with trace_id"| L["Loki / ELK"]
    P & T & L --> G["Grafana: dashboards, alerts,<br/>metric → trace → log jumps"]
```

## What to measure

**RED (for request-driven services):** **R**ate, **E**rrors, **D**uration (latency histograms, percentiles).

**USE (for resources):** **U**tilisation, **S**aturation (queues, waiting), **E**rrors — for CPU, memory, disks, connection pools, thread pools.

**The four golden signals (Google SRE):** latency, traffic, errors, saturation.

**Business metrics:** orders per minute, payments succeeded, messages delivered — often the fastest way to detect real impact.

## SLIs, SLOs and alerting

Define user-centric SLIs (availability, latency under threshold), set SLOs, and alert on **error-budget burn rate**, not on CPU spikes ([Google SRE error budgets](#/blog/google-sre-errorbudgets)). Page on symptoms users feel; ticket on causes.

## Correlation is everything

- Propagate **W3C trace context** (`traceparent`) across HTTP, gRPC and Kafka headers.
- Put `trace_id` and `span_id` in **every log line** (MDC), so you jump from a slow trace to its logs.
- Use **exemplars**: metric data points linked to example trace IDs (Prometheus + Grafana support this).

> [!TIP] Debug with questions, not dashboards
> Dashboards answer questions you predicted. Observability is about slicing data by any dimension (customer, endpoint, version, region) to answer the question you didn't predict — which requires high-quality, correlated telemetry.

## Cost and cardinality

- **Cardinality:** each unique label combination is a time series. Labels like `user_id` or `order_id` on metrics explode cost — put those in traces/logs instead.
- **Sampling:** head-based (cheap, may miss rare errors) vs **tail-based** in the OTel Collector (keep errors and slow traces).
- **Log levels and structure:** structured JSON, no logging of PII/secrets, sensible retention.

## In your stack

- **Spring Boot 3:** Actuator + Micrometer (`http.server.requests` histograms with `percentiles-histogram`), **Micrometer Tracing** with OTel bridge, or the **OpenTelemetry Java agent** for zero-code instrumentation.
- **Context propagation** across `@Async`, executors and reactive code (context-propagation library).
- **Kafka:** consumer lag, end-to-end latency (event time vs processing time), DLQ counts.
- **JVM:** GC pauses, heap, thread pools, HikariCP pool usage — saturation signals that precede outages.

> [!INTERVIEW]
> - *Monitoring vs observability?* Known questions/thresholds vs ability to explore unknown questions with rich, correlated data.
> - *RED vs USE?* Requests (rate, errors, duration) vs resources (utilisation, saturation, errors).
> - *How do you debug a slow request across 10 services?* Distributed trace → slow span → correlated logs → metrics for the dependency.
> - *Why not put user_id on metrics?* Cardinality explosion.

## Key takeaways

1. Metrics detect, traces locate, logs explain.
2. Correlate everything with trace IDs.
3. Alert on SLO burn, not on raw resource metrics.
4. Watch cardinality and sampling for cost.
5. Instrument shared libraries/frameworks for coverage.
