---
tldr: Some functions — reliability, deduplication, encryption, ordering — can only be done *correctly* by the endpoints of a system, because only they know what "correct" means. Building them into the lower layers is at best a performance optimisation and at worst wasted effort. This argument shaped the design of the internet and is the reason your services still need idempotency even over "reliable" infrastructure.
---

## Why this paper exists

In the early 1980s, network designers debated how much intelligence to put inside the network. Should the network guarantee delivery, ordering and deduplication? Or should it be a simple, best-effort pipe with the smarts at the edges?

Saltzer, Reed and Clark gave a principle for deciding. It's one of the most quoted ideas in systems design, and it applies far beyond networks.

## The argument

> A function can be completely and correctly implemented only with the knowledge and help of the application at the endpoints. Providing it as a feature of the communication system itself is not possible. (A partial version may be useful as a performance enhancement.)

The classic example is **careful file transfer**: copy a file from disk on host A to disk on host B. Things can go wrong at every step:

1. Reading the file from A's disk can return wrong bytes.
2. The file-transfer program can have bugs or buffer errors.
3. The network can drop, duplicate or corrupt packets.
4. Host B's software can mangle data before writing.
5. Writing to B's disk can fail.

Suppose the network guarantees perfect delivery. Have you solved the problem? No — steps 1, 2, 4 and 5 can still corrupt the file. The only way to be sure is an **end-to-end check**: B computes a checksum of what it wrote and compares it with A's checksum of the original, retrying the whole transfer on mismatch.

And once you have that end-to-end check, the network's guarantee is no longer needed for *correctness*. It's only an optimisation: if the network loses many packets, end-to-end retries become expensive, so some lower-level reliability makes things faster.

```mermaid
flowchart LR
    A["Disk A"] --> AP["App on A"] --> N1["Network"] --> BP["App on B"] --> B["Disk B"]
    AP -. "end-to-end checksum" .-> BP
    style N1 stroke-dasharray: 5 5
```

## More examples from the paper

- **Delivery guarantees.** A network ack says a packet reached the host, not that the application acted on it. Applications need their own acknowledgement ("your order was placed").
- **Secure transmission.** Encrypting in the network still leaves data exposed inside hosts, and the endpoints still need to authenticate each other. Real security is end-to-end.
- **Duplicate suppression.** The network can suppress duplicate packets, but an application that retries after a timeout will create duplicates the network can't recognise. Only the application knows that two requests mean the same thing.
- **FIFO ordering.** Network ordering doesn't help when the application spreads work across several connections or nodes.
- **Transaction management.** In a distributed database, low-level reliable messaging doesn't remove the need for the application's own commit protocol.

## The nuance people forget

The paper does **not** say "never put reliability in lower layers". It says:

- Correctness must be ensured end to end.
- Lower-layer mechanisms are justified when they make things **cheaper or faster** — for example, link-level retransmission on a lossy wireless link.
- But lower-layer features have costs: every application pays for them, even applications that don't need them (real-time voice would rather lose a packet than wait for a retransmission).

## What it changed

- It became the design philosophy of the **Internet**: IP is best-effort; TCP and applications at the edges add reliability. That "dumb core, smart edges" approach let the internet grow and carry applications nobody had imagined.
- It frames modern debates: **smart pipes vs smart endpoints**. Martin Fowler's microservices guidance — *"smart endpoints and dumb pipes"* — is a direct echo.
- It explains why **exactly-once** is always an end-to-end property, never something a broker can hand you on its own.

## In your stack

- **Kafka "exactly-once"** covers Kafka-to-Kafka processing (idempotent producers and transactions). The moment your consumer writes to MySQL or calls a payment API, you need an end-to-end mechanism: an idempotency key, or a dedupe table updated in the same DB transaction as the side effect.
- **HTTP retries** in Resilience4j or Spring Retry make duplicates *more* likely. The server must deduplicate by request ID — the endpoint is the only place that knows two POSTs mean the same order.
- **TLS at the load balancer** is not end-to-end encryption; traffic between the LB and pods may be plaintext. Service meshes with mTLS move protection closer to the endpoints.
- **The outbox pattern** exists because "save to DB" and "publish to Kafka" can't be made atomic by either system alone. The application coordinates them.
- **Checksums on uploads** (S3 `Content-MD5`, ETags) are end-to-end checks in exactly the paper's sense.

> [!INTERVIEW]
> - *Kafka gives exactly-once, so do I still need idempotent consumers?* Yes, for any side effect outside Kafka. Explain the end-to-end argument.
> - *Where should retries and deduplication live in a microservice chain?* Retries can live anywhere, but deduplication must be at the service that performs the side effect, keyed by a client-supplied idempotency key.
> - *Smart pipes vs dumb pipes?* ESB-style smart middleware couples business logic to infrastructure; keep pipes simple and logic in services.

## Key takeaways

1. Correctness belongs at the endpoints that understand the meaning of the operation.
2. Lower layers can help performance, but can't replace end-to-end checks.
3. Every guarantee you push down is paid for by every user of that layer.
4. "Exactly-once", "secure" and "delivered" are end-to-end properties.
5. Design APIs so the endpoints can verify and deduplicate: idempotency keys, checksums, application-level acks.
