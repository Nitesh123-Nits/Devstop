---
tldr: AWS designs systems to be **statically stable**: they keep working through a failure **without needing to make changes** — no scaling up, no calls to a control plane, no new provisioning — because those actions are exactly what tends to fail during an incident. The two pillars: **separate the data plane from the control plane** (and keep the data plane independent of it), and **pre-provision enough capacity across Availability Zones** to absorb losing one.
---

## Control plane vs data plane

- **Data plane:** the part that does the system's job in real time — routing packets, serving requests, reading/writing data (e.g. running EC2 instances, a load balancer forwarding traffic).
- **Control plane:** the part that makes changes — creating, configuring, scaling and deleting resources (e.g. the EC2 APIs that launch instances, updating load balancer config).

Control planes are typically **more complex** (workflows, databases, many dependencies) and therefore **less available** than data planes. They're also the systems everyone hits at once during an incident ("launch more instances in another AZ!").

## What static stability means

> A system is statically stable if it continues operating correctly when a dependency fails, without needing to make changes.

Example from AWS: **EC2 instances keep running** if the EC2 control plane (APIs to launch/stop instances) is impaired. An instance doesn't need to call the control plane to keep serving — its configuration was pushed to it in advance.

```mermaid
flowchart TB
    subgraph Static["Statically stable (pre-provisioned)"]
      A1["AZ-a: 50% of peak"] 
      A2["AZ-b: 50% of peak"]
      A3["AZ-c: 50% of peak"]
    end
    F["AZ-a fails"] --> R["Remaining AZs already have 100% of peak<br/>→ no scaling needed"]
    subgraph Reactive["Reactive (just-in-time)"]
      B1["AZ-a: 33%"] 
      B2["AZ-b: 33%"]
      B3["AZ-c: 33%"]
    end
    F2["AZ-a fails"] --> S["Must launch instances in b and c<br/>→ depends on control plane during an incident"]
```

## Pre-provisioning across Availability Zones

To survive the loss of one AZ out of three **without scaling**, run enough capacity in each AZ that the other two can carry full peak load: with three AZs, each AZ runs ~50% of peak (150% total). It costs more, but avoids depending on the control plane and on available capacity in the remaining AZs at the worst possible moment — when everyone else is also trying to launch instances.

## Patterns AWS describes

- **Push, don't pull, configuration to the data plane** and let it keep running on the last known good config if the control plane is unavailable.
- **Avoid bimodal behaviour:** systems that behave differently in failure (e.g. switching to a rarely exercised code path) are risky. Prefer designs that do the **same work** in normal and failure conditions ("constant work" — see [DynamoDB](#/paper/dynamodb-2022)).
- **AZ independence:** keep traffic and dependencies within an AZ where possible, so an AZ failure is contained.
- **Active-active over active-standby** when possible; standby systems that only activate during failure are often broken when needed.

> [!TIP] Don't plan to act during the emergency
> Any recovery plan that requires launching, scaling or reconfiguring during a large-scale event depends on systems that are most likely to be overloaded or impaired at that moment. Pre-provision and pre-configure instead.

## Lessons for your systems

1. **Kubernetes:** spread replicas across zones (topology spread constraints) and size replicas so the remaining zones handle full load without the cluster autoscaler adding nodes. PodDisruptionBudgets for maintenance.
2. **Cache config locally:** services should keep running with the last known feature flags, secrets and routing config if the config server (Spring Cloud Config, Consul, a flag service) is down.
3. **Don't make startup depend on many services** — a cold-start dependency chain turns a partial outage into a full one.
4. **Databases:** Multi-AZ standbys that are kept hot and tested; avoid failover procedures that require manual reconfiguration.
5. **Test zone failure** with game days.

> [!INTERVIEW]
> - *Control plane vs data plane?* Making changes vs doing the work; data plane should not depend on control plane availability.
> - *What is static stability?* Continuing to operate through dependency failure without making changes.
> - *How many instances to survive an AZ loss?* Enough that remaining AZs carry peak: e.g. 3 AZs × 50% of peak.
