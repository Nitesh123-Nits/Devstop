---
tldr: Load balancers spread traffic across healthy instances and hide failures. **L4** balancers route TCP/UDP connections by address and port (fast, protocol-agnostic); **L7** balancers understand HTTP/gRPC and route by path, header or cookie. Algorithms range from round robin to **least-outstanding-requests** and **power of two choices**; **consistent hashing** gives affinity. Above them, **DNS/anycast global load balancing** steers users to regions.
---

## Layers of load balancing

```mermaid
flowchart LR
    U["Users"] --> G["Global: DNS / anycast / GSLB<br/>pick a region"]
    G --> L4["L4 LB (Maglev, NLB)<br/>connections → proxies"]
    L4 --> L7["L7 proxies (Envoy, NGINX, ALB, Gateway)<br/>route by path/header"]
    L7 --> S1["Service instances"]
    L7 --> S2["Service instances"]
```

- **Global (GSLB):** DNS-based (latency/geo routing, health-aware), or **anycast** (same IP advertised from many locations; BGP routes users to the nearest).
- **L4 (transport):** forwards packets/connections without reading HTTP. Very high throughput; [Google Maglev](#/blog/google-maglev) uses consistent hashing so connections stick to the same backend even as LBs scale. AWS NLB.
- **L7 (application):** terminates TLS, reads requests, routes by URL/host/header, retries, rewrites, observability. Envoy, NGINX, HAProxy, AWS ALB, Spring Cloud Gateway, [Cloudflare Pingora](#/blog/cloudflare-pingora).
- **Client-side load balancing:** clients pick instances from service discovery (Spring Cloud LoadBalancer, gRPC client LB) — no extra hop.

## Algorithms

| Algorithm | How | Notes |
|---|---|---|
| Round robin | Rotate through instances | Ignores load and request cost |
| Weighted round robin | More traffic to bigger instances | Static weights |
| Least connections / least outstanding requests | Send to the least busy | Good for uneven request costs |
| **Power of two choices** | Pick 2 at random, choose the less loaded | Near-optimal with little state; used widely (Envoy, Finagle) |
| EWMA latency (peak EWMA) | Prefer instances with lower recent latency | Adapts to slow nodes |
| Consistent hashing / ring hash / Maglev | Same key → same backend | Session affinity, cache locality |
| Random | Pick at random | Surprisingly fine at scale |

> [!TIP] Round robin is not "fair" for uneven work
> If some requests take 10 ms and others 2 s, round robin piles slow requests on unlucky instances. Least-outstanding-requests or power-of-two-choices balance actual load.

## Health and failure handling

- **Active health checks** (probe an endpoint) and **passive** ones (**outlier detection**: eject instances returning errors or high latency).
- **Connection draining** on deploys: stop sending new requests, let in-flight requests finish (graceful shutdown in Spring Boot: `server.shutdown=graceful`).
- **Slow start:** ramp traffic to newly started instances (cold JVM, cold caches).
- **Retries at the LB** must respect idempotency and budgets.

## Sticky sessions — usually avoid

Session affinity (cookie or IP hash) makes scaling and failover worse. Prefer stateless services with session state in Redis/JWTs. Use affinity only where locality matters (WebSocket connections, per-entity actors, caches) — via consistent hashing.

## Long-lived connections

gRPC/HTTP/2 and WebSockets multiplex many requests over few connections; **L4 balancing per connection** can leave instances imbalanced. Use L7 (request-level) balancing for gRPC, or client-side balancing; periodically recycle connections.

## In your stack

- **Kubernetes:** `Service` (kube-proxy, L4, roughly random), **Ingress/Gateway API** (L7), and a service mesh for request-level LB, retries and outlier detection.
- **Spring Cloud LoadBalancer** for client-side balancing (round robin or random by default; customise for zone preference or weighted).
- **AWS:** ALB (L7) for HTTP, NLB (L4) for TCP/extreme throughput, Route 53 for global routing.

> [!INTERVIEW]
> - *L4 vs L7 load balancing?* Connection-level vs request-level, capabilities and costs.
> - *Why is power of two choices good?* Near least-loaded performance with minimal coordination.
> - *How do you balance gRPC traffic?* L7/client-side LB because HTTP/2 multiplexes on long-lived connections.
> - *How do you deploy without dropping requests?* Readiness probes, draining, graceful shutdown, slow start.

## Key takeaways

1. Global, L4 and L7 balancing solve different problems.
2. Choose load-aware algorithms for uneven request costs.
3. Health checks plus outlier detection remove bad instances fast.
4. Avoid sticky sessions unless locality is the point.
5. Long-lived multiplexed connections need request-level balancing.
