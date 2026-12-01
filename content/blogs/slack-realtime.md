---
tldr: Slack delivers messages, typing indicators and presence to millions of simultaneously connected clients in real time. Clients hold **WebSocket** connections to **Gateway Servers** near them; each channel is owned by a **Channel Server** chosen by **consistent hashing**; **Admin Servers** and the web app (webapp) handle persistence and API calls. A message is written to the database by the API, then fanned out by the channel server to every gateway with subscribers — a clean pub/sub design for chat at scale.
---

## The problem

Slack's real-time system must:

- Keep **millions of WebSocket connections** open simultaneously.
- Deliver a message to every online member of a channel **within milliseconds**, worldwide.
- Handle events beyond messages: reactions, typing, presence, channel membership changes.
- Survive server failures without users noticing much.

## The components

```mermaid
flowchart LR
    Client["Slack client"] <-->|"WebSocket"| GS["Gateway Server<br/>(stateful, per region)"]
    Client -->|"HTTP API: send message"| WA["Webapp (API)"]
    WA --> DB[("Database")]
    WA -->|"publish to channel"| AS["Admin Server"]
    AS --> CS["Channel Server<br/>(owns channel via consistent hashing)"]
    CS -->|"fan out"| GS
    CS --> GS2["Other Gateway Servers"]
    GS2 <--> Client2["Other members"]
```

- **Channel Servers (CS):** stateful, in-memory servers. Each holds the recent history and subscriber information for a set of channels. Channels are assigned to channel servers using **consistent hashing**, so every component knows which CS owns a channel. Slack reported that at peak each host serves on the order of **16 million channels**.
- **Gateway Servers (GS):** stateful servers that hold users' WebSocket connections and their **channel subscriptions**. Deployed in multiple regions so users connect to a nearby gateway (via Envoy at the edge). A gateway subscribes to the channel servers for all channels its connected users care about.
- **Admin Servers (AS):** stateless servers that interface between the webapp and channel servers, routing messages to the right CS.
- **Presence Servers (PS):** track which users are online, also routed by consistent hashing on user ID.
- **Consistent Hash Ring Manager (CHARM):** manages the hash ring for channel servers, so a failed CS can be replaced quickly (they reported replacing a CS within about 20 seconds) with channels remapped to the new server.

## Sending a message

1. The client sends the message via the **HTTP API** to the webapp (not over the WebSocket).
2. The webapp **persists** it to the database.
3. The webapp sends it to an **Admin Server**, which looks up the channel's **Channel Server** via the hash ring.
4. The **Channel Server** fans the message out to every **Gateway Server** subscribed to that channel.
5. Each gateway pushes it to the relevant users' **WebSocket** connections.

When a client connects, it fetches a user token and WebSocket details from the webapp, connects to the nearest gateway, and the gateway loads the user's channels and subscribes to the relevant channel servers. Events like typing indicators are **transient** — they go through the same pub/sub path without being stored.

> [!TIP] Persist first, fan out second
> Writing to the database before fan-out means the message is durable and has an ID; the real-time path can then be optimised for speed, and clients can recover missed events by fetching history.

## Results reported

Slack described this architecture serving **millions of concurrent connections** and delivering messages across the globe in a few hundred milliseconds or less, with servers deployed regionally to reduce latency.

## Lessons for your systems

1. **Separate the connection tier from the logic tier:** gateways only manage connections and subscriptions; channel servers own channel state.
2. **Consistent hashing** routes each channel/user to one owner and minimises remapping on failure.
3. **Writes via HTTP API, pushes via WebSocket:** simpler retries, auth and idempotency for sends.
4. **Spring equivalents:** Spring WebSocket/STOMP with an external broker relay (RabbitMQ) or Redis pub/sub for fan-out across instances; sticky sessions or a connection registry to know which instance holds which socket.
5. **Recovery:** on reconnect, clients fetch missed messages since their last seen ID — don't rely on the real-time path for durability.

> [!INTERVIEW]
> - *Design a chat system like Slack/WhatsApp.* WebSocket gateways, channel ownership via consistent hashing, persist-then-fan-out, presence service, reconnection and history sync.
> - *How do you route a message to users connected to different servers?* Pub/sub between channel owners and gateways (or Redis/Kafka), with a subscription registry.
> - *Why consistent hashing for channel servers?* Each channel has a known owner; adding/removing servers remaps few channels.
