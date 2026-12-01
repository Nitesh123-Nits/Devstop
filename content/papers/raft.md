---
tldr: Raft is a consensus algorithm equivalent to Multi-Paxos in fault tolerance and performance, but designed for **understandability**. It splits consensus into **leader election**, **log replication** and **safety**, uses a **strong leader**, **randomised election timeouts** and **terms** as a logical clock. It's now the default consensus algorithm in etcd, Consul, CockroachDB, TiKV and Kafka's KRaft.
---

## Why this paper exists

Ongaro and Ousterhout observed that Paxos was famously hard to understand and that real implementations diverged heavily from the published algorithm, because so many practical details (multi-decree logs, membership changes, leader election) were left unspecified.

They made **understandability** the primary design goal. They even ran a user study: students learning both algorithms scored better on Raft quizzes than on Paxos quizzes.

## Server states and terms

Each server is a **follower**, **candidate** or **leader**. Time is divided into **terms**, numbered with consecutive integers. Each term begins with an election; at most one leader is elected per term. Terms act as a **logical clock**: any server that sees a higher term updates its own and steps down to follower. Messages with stale terms are rejected.

```mermaid
stateDiagram-v2
    [*] --> Follower
    Follower --> Candidate: election timeout, no heartbeat
    Candidate --> Candidate: split vote, timeout, new term
    Candidate --> Leader: votes from majority
    Candidate --> Follower: discovers current leader or higher term
    Leader --> Follower: discovers higher term
```

Only two RPCs are needed for the core algorithm: **RequestVote** and **AppendEntries** (which doubles as the heartbeat).

## Leader election

1. Followers expect periodic heartbeats. If none arrives within the **election timeout**, a follower increments its term, becomes a candidate, votes for itself and requests votes from all servers.
2. Each server votes for **at most one** candidate per term, first come first served (subject to the safety rule below).
3. A candidate with votes from a **majority** becomes leader and starts sending heartbeats.
4. If votes split, candidates time out and retry in a new term.

**Randomised timeouts** (e.g. 150–300 ms) make split votes rare: usually one server times out first, wins, and heartbeats the others before they time out.

## Log replication

The leader accepts client commands, appends them to its log, and sends **AppendEntries** to followers. Each entry carries the **term** it was created in and its **index**.

- An entry is **committed** once the leader has replicated it on a majority. The leader then applies it to its state machine and returns the result. Followers learn the commit index from later AppendEntries and apply entries in order.
- **Log Matching Property:** if two logs contain an entry with the same index and term, the logs are identical up to that index. AppendEntries enforces this with a consistency check: it includes the index and term of the entry immediately preceding the new ones; a follower rejects the request if it doesn't match.
- On rejection, the leader **decrements nextIndex** for that follower and retries, until logs match — then overwrites the follower's conflicting entries. The leader never deletes or overwrites its own log.

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader (term 3)
    participant F1 as Follower 1
    participant F2 as Follower 2
    C->>L: SET x=5
    L->>L: append entry (idx 7, term 3)
    L->>F1: AppendEntries(prev=6/3, entry 7)
    L->>F2: AppendEntries(prev=6/3, entry 7)
    F1-->>L: success
    Note over L: majority (L + F1) → commit idx 7, apply
    L-->>C: OK
    F2-->>L: success (late)
```

## Safety

**Election restriction:** a voter denies its vote if its own log is **more up-to-date** than the candidate's (compare last entry's term, then log length). Since committed entries live on a majority, and a winner needs a majority of votes, the new leader must contain every committed entry. This gives the **Leader Completeness Property**.

**Committing entries from previous terms:** a leader only counts replicas to commit entries from **its own current term**. Earlier-term entries become committed indirectly when a current-term entry after them commits. (The paper's Figure 8 shows how counting old-term replicas could otherwise let a committed entry be overwritten.)

Timing requirement for availability: `broadcastTime ≪ electionTimeout ≪ MTBF`.

## Membership changes

Changing the cluster from configuration C_old to C_new directly can create two disjoint majorities. Raft's paper uses **joint consensus**: a transitional configuration requiring majorities from **both** old and new sets for elections and commitment. (Ongaro's dissertation later recommended simpler **single-server changes**, adding or removing one server at a time, which is what most implementations use.)

## Log compaction and clients

- **Snapshots:** each server snapshots its state machine and discards log entries up to that point; the leader sends **InstallSnapshot** to followers that fall too far behind.
- **Clients** find the leader (followers redirect). For **exactly-once** semantics, clients attach unique serial numbers so the state machine ignores duplicates.
- **Linearizable reads** must not return stale data from a deposed leader: the leader commits a no-op at the start of its term and confirms leadership with a heartbeat round before serving reads (or uses leases with clock assumptions).

## Design trade-offs

| Choice | Gain | Cost |
|---|---|---|
| Strong leader | Simple log flow | Leader is a throughput bottleneck; failover gap |
| Randomised timeouts | Simple elections | Brief unavailability during elections |
| Majority quorums | Tolerates f of 2f+1 | Write latency = majority round trip |
| Logs flow only leader→follower | Easy reasoning | No multi-leader writes |

## What it changed

- Made consensus **teachable and implementable**. Dozens of open-source implementations exist.
- **etcd** (Kubernetes' datastore), **Consul**, **CockroachDB**, **TiKV**, **YugabyteDB**, **RethinkDB**, **NATS JetStream**, **RabbitMQ quorum queues**, and **Kafka KRaft** all use Raft or close variants.

## In your stack

- Every **Kubernetes** cluster's state lives in etcd's Raft log — that's why etcd needs 3 or 5 members and low disk latency (fsync on every entry).
- **Kafka KRaft controllers** replicate cluster metadata with a Raft-based quorum.
- **RabbitMQ quorum queues** replaced mirrored queues with Raft for safer replication.
- Leader election for Spring schedulers can piggyback on these systems rather than reinventing heartbeats.
- Slow disks make etcd leaders miss heartbeats → elections → API server errors. Raft performance is fsync performance.

> [!INTERVIEW]
> - *How does Raft prevent two leaders?* One vote per server per term and majority wins; stale leaders step down on seeing higher terms.
> - *Why randomised election timeouts?* To avoid repeated split votes.
> - *How does a new leader ensure it has all committed entries?* The election restriction: voters reject candidates with less up-to-date logs.
> - *Raft vs Paxos?* Same fault tolerance; Raft specifies the full system (election, log, membership) and is easier to reason about.

## Key takeaways

1. Design for understandability; correct systems are ones people can reason about.
2. Decompose consensus: elect a leader, replicate a log, enforce safety rules.
3. Terms are a logical clock that detects stale leaders.
4. Election restriction guarantees new leaders hold all committed data.
5. Consensus throughput and stability depend on disk and network latency.
