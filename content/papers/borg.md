---
tldr: Borg runs hundreds of thousands of jobs across clusters of tens of thousands of machines at Google. Users declare **jobs** of **tasks** with resource requests and priorities; a replicated **Borgmaster** and a **scheduler** pack them onto machines, mixing latency-sensitive **prod** services with **batch** work to drive high utilisation. Its lessons — and its mistakes — shaped Kubernetes directly.
---

## Why this paper exists

Google had been running Borg for over a decade before publishing. The paper explains how Google hides the details of resource management and failure handling from its engineers, and how it achieves high utilisation by **sharing machines** between very different workloads.

Borg's goals:
1. Hide resource management and failure handling so users focus on their applications.
2. Operate with very high reliability and availability, and support applications that do the same.
3. Run workloads across tens of thousands of machines effectively.

## The user's view

- **Workloads:** long-running **services** that should never go down (Gmail, Search frontends, Bigtable) — called **prod** — and **batch jobs** that take seconds to days and tolerate disruption — **non-prod**.
- A **cell** is a set of machines managed as a unit (median about 10,000 machines). Clusters usually host one large cell.
- A **job** has a name, owner and number of **tasks**; each task runs a binary in a container with declared resource requirements (CPU in milli-cores, RAM, disk, ports). Jobs are described in **BCL**, a declarative configuration language.
- **Allocs** reserve resources on a machine for one or more tasks (like a pod). 
- **Priority and quota:** high-priority tasks can **preempt** lower ones. Priority bands: monitoring, production, batch, best effort. **Quota** decides admission — what a team is allowed to run — and is purchased in advance per priority.
- **Naming:** the **Borg Name Service (BNS)** gives each task a stable name written into Chubby, used for service discovery and load balancing. 

## Architecture

```mermaid
flowchart TB
    User["borgcfg / web UI / CLI"] --> BM
    subgraph BM["Borgmaster (5 replicas, Paxos)"]
      Main["main process<br/>state, RPCs"]
      Sched["scheduler"]
    end
    BM --> L1["Borglet<br/>machine 1"]
    BM --> L2["Borglet<br/>machine 2"]
    BM --> L3["Borglet<br/>machine N"]
    L1 --> T1["tasks in containers"]
```

- **Borgmaster:** a logically centralised controller replicated **five times**, with state stored in a Paxos-based store; one elected master handles mutations. Checkpoints plus a change log allow restoring state and debugging with **Fauxmaster**, a high-fidelity simulator.
- **Scheduler:** a separate process that scans a pending queue by priority. **Feasibility checking** finds machines that meet constraints and have resources (counting resources usable by preempting lower priorities); **scoring** picks the best. Google evolved from pure "worst fit" or "best fit" to a hybrid to reduce stranded resources.
- **Borglet:** a local agent on each machine that starts/stops tasks, manages resources, rolls logs and reports state. The Borgmaster polls Borglets (rather than having them push), controlling the rate and avoiding recovery storms. **Link shards** parallelise this communication.

## Scaling the scheduler

Scheduling a large cell quickly needed several tricks:
- **Score caching** until machine properties change.
- **Equivalence classes:** tasks with identical requirements are scored once.
- **Relaxed randomisation:** examine machines in random order until "enough" feasible ones are found, instead of scoring every machine.

A full cell's workload could be scheduled from scratch in a few hundred seconds.

## Availability

- Automatic **rescheduling** of evicted tasks, spreading tasks across failure domains (machines, racks, power domains), rate-limited disruption, and avoiding repeat crashes of task-machine pairs.
- **Running tasks keep running** if the Borgmaster or Borglet goes down — the control plane being unavailable doesn't take down the data plane.
- Borgmaster availability was 99.99% in practice.

## Utilisation: why sharing matters

The paper's experiments use **cell compaction**: how small could a cell be and still fit a given workload?

- **Segregating prod and non-prod** would need roughly 20–30% more machines.
- Splitting users into separate cells would need many more machines.
- Fine-grained resource requests (not fixed-size buckets) save significant capacity.

**Resource reclamation:** tasks reserve resources but often use less. Borg estimates actual usage (the **reservation**) and lets lower-priority batch tasks use the slack, killing or throttling them if prod needs it back. About 20% of the workload ran in reclaimed resources in a median cell.

> [!TIP] Overcommit with priorities
> Mixing prod and batch on the same machines, with preemption and reclamation, is how Borg achieved high utilisation. Latency-sensitive tasks get priority on CPU; batch work soaks up the leftover.

## Isolation

Tasks run in Linux **cgroups**-based containers. **Compressible** resources (CPU, disk I/O) are throttled; **non-compressible** ones (memory, disk space) cause the lowest-priority task to be killed. Latency-sensitive tasks can reserve physical cores.

## Lessons learned (the Kubernetes connection)

**The bad:**
- **Jobs were the only grouping mechanism** — users encoded metadata in job names. *Kubernetes uses labels.*
- **One IP address per machine** made port allocation a scheduling problem. *Kubernetes gives each pod its own IP.*
- Features optimised for power users made the system complex for casual ones.

**The good:**
- **Allocs** are useful. *Kubernetes pods.*
- **Cluster management is more than task management:** naming and load balancing matter. *Kubernetes services.*
- **Introspection is vital:** surface debugging information to users.
- **The master is the kernel of a distributed system:** keep it a small core with well-defined APIs and build other functions as separate components that interact via those APIs. *Kubernetes' API server plus controllers.*

## What it changed

- Borg's successor **Omega** explored shared-state scheduling; Kubernetes (2014) was built from Borg/Omega lessons by many of the same engineers.
- Made containers, declarative config, bin-packing and priority/preemption standard practice for running services.

## In your stack

- Your **Kubernetes Deployment** = Borg job; **Pod** = alloc; **requests/limits** = Borg resource requests and isolation; **PriorityClass** = Borg priority; **ResourceQuota** = Borg quota.
- Set **requests** honestly: the scheduler packs by requests, not usage. Inflated requests waste capacity; deflated ones cause noisy neighbours.
- **Memory limits kill** (OOMKilled) while **CPU limits throttle** — the compressible vs non-compressible distinction from Borg. JVM heap must fit within the container limit with headroom.
- **PodDisruptionBudgets** and topology spread constraints are Borg's rate-limited disruption and failure-domain spreading.

> [!INTERVIEW]
> - *How does Kubernetes relate to Borg?* Pods/allocs, labels instead of job names, IP-per-pod, controllers around an API server.
> - *Why mix batch and services on the same nodes?* Utilisation; priorities and preemption protect latency-sensitive work.
> - *CPU vs memory limits?* CPU is compressible (throttled); memory isn't (killed).

## Key takeaways

1. Declarative jobs with resource requests let a central system do the packing.
2. Sharing machines across workloads with priorities saves a lot of hardware.
3. Reclaim reserved-but-unused resources for best-effort work.
4. The control plane failing must not stop running workloads.
5. Keep the master a small core with APIs; build features as separate components.
