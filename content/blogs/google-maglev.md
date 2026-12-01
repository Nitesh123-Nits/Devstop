---
tldr: **Maglev** is Google's software network load balancer, in production since 2008, running on ordinary Linux servers instead of dedicated hardware appliances. Routers spread packets across Maglev machines with **ECMP**; each machine uses **kernel-bypass packet processing**, **connection tracking** and a novel **consistent hashing algorithm (Maglev hashing)** to pick backends, so connections survive Maglev machines being added or removed. Backends reply directly to clients (**direct server return**). It inspired cloud load balancers and open-source projects like Katran.
---

## The problem

Traditional hardware load balancers are expensive, scale up rather than out, and are typically deployed in active-passive pairs — wasting half the capacity and limiting resilience. Google needed load balancing for enormous traffic (Search, Gmail, YouTube, Cloud) that could:

- **Scale out** by adding commodity machines.
- **Survive failures** without dropping existing connections.
- Be **upgraded and changed** quickly in software.

## Architecture

```mermaid
flowchart LR
    U["Users → VIP"] --> R["Router (ECMP)<br/>spreads packets across Maglevs"]
    R --> M1["Maglev 1"]
    R --> M2["Maglev 2"]
    R --> M3["Maglev N"]
    M1 -->|"GRE-encapsulated packet"| B1["Backend service endpoint"]
    M2 --> B1
    M3 --> B2["Backend"]
    B1 -->|"direct server return"| U
```

- Each service has **virtual IPs (VIPs)**. Maglev machines announce VIPs to routers via **BGP**.
- Routers use **ECMP** (equal-cost multi-path) to spread packets across all Maglev machines — every Maglev is active.
- Each Maglev chooses a backend for the packet, **encapsulates** it (GRE) and forwards it. The backend decapsulates and replies **directly to the client** (direct server return), so the large response traffic bypasses Maglev entirely.

## Fast packet processing

Maglev bypasses the Linux networking stack: packets move directly between the NIC and Maglev's user-space process via shared memory rings, with steering, hashing and forwarding done in a tight loop. The paper reports a single machine could saturate a **10 Gbps** link with small packets.

## Keeping connections stable: two mechanisms

A TCP connection's packets must all go to the **same backend**. But ECMP may send a connection's packets to a **different Maglev** (when Maglevs are added/removed), and backends change too.

1. **Connection tracking:** each Maglev keeps a local table mapping a connection's 5-tuple to its chosen backend.
2. **Consistent hashing (Maglev hashing):** when a packet arrives at a Maglev that has no tracking entry (e.g. after ECMP rebalancing), it hashes the 5-tuple into a **lookup table** shared in content by all Maglevs (built from the same backend list). So any Maglev picks the **same backend** for a connection.

**Maglev hashing** builds a lookup table (size a prime number, e.g. 65,537) where each backend fills entries according to its own permutation of positions, taking turns. The result:
- **Near-perfect balance:** each backend gets almost the same number of entries.
- **Minimal disruption:** when a backend is added or removed, only a small fraction of entries change.

It favours balance slightly over minimal disruption compared with ring-based [consistent hashing](#/concept/consistent-hashing) — a deliberate trade-off for load balancing.

> [!TIP] Two layers of stickiness
> Local connection tracking handles the common case; a globally consistent hash handles the cases where tracking state is missing. Together they keep connections alive through failures and scaling.

## Operational lessons in the paper

- **Software beats appliances** for agility: features and fixes ship like any other software.
- **N+1 active redundancy** replaced active-passive pairs.
- Health checking of backends, gradual rollouts, and careful handling of fragmented packets and connection table limits.

## Lessons for your systems

1. **L4 vs L7:** Maglev is L4 — fast, protocol-agnostic. L7 proxies (Envoy, ALB, Spring Cloud Gateway) sit behind for HTTP routing ([load balancing](#/concept/load-balancing)).
2. **Cloud equivalents:** Google Cloud's external load balancers are built on Maglev; AWS NLB solves a similar problem; Meta's **Katran** (XDP/eBPF) is an open-source L4 balancer with similar ideas.
3. **Stickiness through consistent hashing** is how you keep sessions, caches or WebSockets on the same backend as fleets change.
4. **Direct server return** and offloading big responses away from proxies matter at scale.

> [!INTERVIEW]
> - *How does Google load-balance without hardware appliances?* ECMP across software L4 balancers, consistent hashing, connection tracking, DSR.
> - *Why consistent hashing in a load balancer?* So any LB instance picks the same backend for a connection, minimising disruption on changes.
> - *L4 vs L7 load balancing?* Connection-level speed vs request-level intelligence.
