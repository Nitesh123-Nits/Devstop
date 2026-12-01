---
tldr: Figma lets many people edit the same design file simultaneously. Rather than use **operational transforms** (OT, as in Google Docs) or a full **CRDT** system, Figma built a simpler, centralised approach: a **server is the authority** for each document; the document is a tree of objects with properties; clients send property changes over WebSockets; conflicts are resolved by **last-writer-wins per property** at the server. CRDT ideas inspired the design, but the central server let them keep it simple and fast.
---

## The problem

Design files are trees of objects (frames, shapes, text) each with many properties (position, colour, size, parent). Multiple users can edit at once. Requirements:

- Changes appear **instantly** for the person making them (no waiting for a server round trip).
- Everyone **converges** to the same document.
- The system must be **simple enough** to build and evolve quickly with a small team.
- Offline or flaky connections should recover gracefully.

## Why not OT or pure CRDTs?

- **Operational transforms** (used by Google Docs for text) transform concurrent operations against each other. They're powerful for text editing but notoriously complex — the number of operation pairs to handle grows quickly — and Figma's data isn't primarily linear text.
- **CRDTs** (conflict-free replicated data types) guarantee convergence without a central authority, designed for decentralised systems. But they carry overhead (metadata, tombstones) and complexity that Figma didn't need — because Figma **does** have a central server.

Figma took inspiration from CRDTs (e.g. last-writer-wins registers, and ideas for ordered sequences) but used the server to simplify.

## The design

```mermaid
sequenceDiagram
    participant A as Client A
    participant S as Multiplayer server (authority for the file)
    participant B as Client B
    A->>A: set rect.color = red (apply locally, pending)
    A->>S: change: (rect, color, red)
    B->>S: change: (rect, color, blue)
    S->>S: apply in arrival order — last writer wins per property
    S->>A: broadcast (rect, color, blue)
    S->>B: ack
    Note over A: A's pending change was overwritten by a later one, so A shows blue
```

- **One server process per document** holds the authoritative state. Clients connect via **WebSockets**.
- The document is modelled as a map of objects: `ObjectID → (Property → Value)`. Changes are at the granularity of **one property of one object**.
- **Last-writer-wins per property:** if two users change *different* properties of the same object, both changes survive. If they change the *same* property, the one the server receives last wins. Conflicts are rare in practice because people rarely edit the exact same property at the same instant.
- **Optimistic local updates:** a client applies its own change immediately. To avoid flicker, while a client has an **unacknowledged** change to a property, it ignores server updates to that property until its change is acknowledged.
- **Object creation:** clients generate **unique IDs** themselves (client ID + counter), so objects can be created offline without collisions.
- **Deletion:** the server stores the deleted object's data in the undo buffer of the client that deleted it, so undo can restore it.
- **Parent-child relationships (the tree):** moving objects can create **cycles** if two users concurrently reparent objects into each other. The server rejects changes that would create a cycle; clients temporarily handle cycles until the server's view arrives.
- **Ordering children:** to order siblings without reindexing, Figma uses **fractional indexing** — each child has a position that's a fraction between its neighbours, so inserting between two items picks a value between them.

> [!TIP] Use the central server you already have
> Decentralised algorithms solve a harder problem than many apps have. If a server is always in the loop, it can be the tiebreaker — and the system gets dramatically simpler.

## Undo and offline

Undo in multiplayer is subtle: undoing shouldn't revert other people's changes. Figma's rule: undo reverts your own changes so that redoing puts the document back to the state it was in for you. Offline edits are queued and sent on reconnect, and the server merges them with the same per-property rule.

## Lessons for your systems

1. **Granular state + LWW per field** is often enough for collaborative features (shared settings, kanban boards): send field-level patches, not whole documents.
2. **Optimistic UI with pending-change tracking** avoids flicker in real-time apps.
3. **Client-generated IDs** (UUIDv7/ULID) let clients create entities offline.
4. **Fractional indexing** for user-ordered lists (e.g. drag-and-drop ordering) avoids rewriting every row's position.
5. **One owner per document** (consistent hashing of document ID to a server/actor, or a single-writer partition in Kafka) gives a natural serialisation point.

> [!INTERVIEW]
> - *Design Google Docs/Figma-style collaboration.* OT vs CRDT vs server-authoritative LWW; WebSockets; per-document actor; offline queue; undo semantics.
> - *What's a CRDT?* Data types whose concurrent updates merge deterministically without coordination (G-counters, OR-sets, LWW-registers, RGA for sequences).
> - *How do you order items without reindexing?* Fractional indexing/lexicographic keys between neighbours.
