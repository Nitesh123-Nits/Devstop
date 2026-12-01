---
tldr: Production RAG is a search system plus a generator. Quality depends far more on **ingestion (parsing, chunking, metadata)**, **retrieval (hybrid search, filters, reranking)** and **evaluation** than on the LLM. Agents add **tool calling** in a loop ([ReAct](#/paper/react)) and need engineering guardrails: least-privilege tools, validation, budgets, human approval for risky actions, and tracing.
---

## The RAG pipeline

```mermaid
flowchart LR
    subgraph Ingest["Ingestion (async, event-driven)"]
      Src["Docs, tickets, wiki, DB"] --> Parse["Parse + clean"] --> Chunk["Chunk with structure + overlap"] --> Emb["Embed"] --> VS[("Vector + keyword index<br/>with metadata/ACLs")]
    end
    subgraph Query["Query path"]
      Q["Question"] --> RW["Rewrite / expand"] --> HS["Hybrid search + filters"] --> RR["Rerank top-k"] --> PR["Prompt with citations"] --> LLM["LLM"] --> A["Grounded answer"]
    end
    VS --> HS
```

## Ingestion: where most quality is won or lost

- **Parsing:** PDFs, tables, HTML, code — preserve headings and structure; extract tables properly.
- **Chunking:** split by semantic boundaries (headings, paragraphs), typically a few hundred tokens with some overlap; keep **parent context** (document title, section path) in each chunk; consider "small chunks for retrieval, larger parent sections for the prompt".
- **Metadata:** source, URL, version, timestamps, tenant, **access control lists**, document type — used for filtering and citations.
- **Freshness:** event-driven re-indexing (CDC/webhooks → Kafka → embedder), deletes propagated, embedding model version tracked.

## Retrieval

- **Dense (vector) search:** embeddings capture meaning ([RAG paper's DPR](#/paper/rag)); stored in pgvector, OpenSearch/Elasticsearch, Redis, Pinecone, Weaviate, Milvus. Approximate nearest neighbour indexes (HNSW, IVF) trade recall for speed.
- **Sparse (keyword/BM25) search:** exact terms, IDs, error codes, product names — where embeddings are weak.
- **Hybrid search:** combine both (e.g. reciprocal rank fusion) — usually the biggest single retrieval improvement.
- **Filters first:** tenant and permission filters at query time — **never rely on the prompt to hide data**.
- **Reranking:** a cross-encoder or LLM reranker re-scores the top 20–100 candidates; send the best handful to the LLM.
- **Query transformation:** rewrite conversational questions into standalone queries; multi-query or HyDE for recall; decomposition for multi-hop questions.

> [!TIP] Retrieval quality is the ceiling
> If the right chunk isn't retrieved, no prompt or model can answer correctly. Measure recall@k on a labelled set before tuning prompts.

## Generation

- Instruct the model to answer **only from provided context**, cite sources (chunk IDs), and say when it doesn't know.
- Put the most relevant chunks first; keep context focused (cost, latency, "lost in the middle").
- Use **structured output** (JSON schema) when results feed code.

## Evaluation and observability

- **Offline eval set:** real questions with expected answers/sources; metrics for retrieval (recall@k, MRR), **faithfulness/groundedness**, answer relevance, correctness. LLM-as-judge with spot human review.
- **Online:** user feedback, citation clicks, "no answer" rate, latency, token cost.
- **Tracing:** one trace per request covering rewrite → retrieval (with chunk IDs and scores) → rerank → LLM call.

## From RAG to agents

Agents let the model **call tools** (search, SQL, APIs) in a loop: reason → act → observe ([ReAct](#/paper/react)). Retrieval becomes one tool among many ("agentic RAG"). The **Model Context Protocol (MCP)** standardises how tools and data sources are exposed to models.

**Guardrails for production agents:**
- **Least privilege:** tools scoped to the user's permissions; read-only by default.
- **Validate tool arguments** like any untrusted input; parameterised queries only.
- **Human approval** for irreversible or costly actions (payments, deletes, emails).
- **Budgets:** max steps, tokens, time; loop detection.
- **Prompt injection defence:** treat retrieved content and tool outputs as data, not instructions; isolate untrusted content; restrict what tools can do when untrusted data is in context.
- **Idempotent side effects** with keys ([idempotency](#/concept/idempotency)).

## In your stack

- **Spring AI:** `VectorStore` (pgvector, Redis, Elasticsearch…), `QuestionAnswerAdvisor`/RAG advisors, `@Tool` methods for tool calling, MCP client/server support, structured output conversion.
- **Ingestion as a pipeline:** Spring Batch or Kafka consumers for parse → chunk → embed → upsert, with retries and DLQs.
- **Security:** row-level ACL metadata on chunks, filter by the authenticated user's groups on every query.

> [!INTERVIEW]
> - *Design a RAG system for internal docs with permissions.* Ingestion, chunking, hybrid retrieval with ACL filters, reranking, citations, evals, freshness.
> - *How do you improve a RAG system that gives wrong answers?* Diagnose retrieval vs generation with evals; fix chunking, hybrid search, reranking, prompts.
> - *How do you make an AI agent safe?* Least-privilege tools, validation, approval, budgets, injection defences, tracing.
> - *Fine-tuning vs RAG?* Knowledge freshness/citations vs behaviour/style.

## Key takeaways

1. RAG is a search problem first.
2. Chunking, metadata and hybrid retrieval drive quality.
3. Enforce permissions in retrieval, never in prompts.
4. Evaluate retrieval and faithfulness continuously.
5. Agents need the same rigour as any system that takes actions: least privilege, validation, budgets, tracing.
