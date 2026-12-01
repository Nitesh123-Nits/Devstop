---
tldr: RAG combines a **parametric memory** (a pre-trained seq2seq generator, BART) with a **non-parametric memory** (a dense vector index of Wikipedia searched by a neural retriever, DPR). For each query it retrieves relevant passages and conditions generation on them, training retriever and generator end to end. It set state of the art on open-domain QA, produced more specific and factual text, and made knowledge **updatable by swapping the index** — the pattern behind almost every enterprise LLM app today.
---

## Why this paper exists

Large pre-trained language models store a surprising amount of knowledge in their weights. But that knowledge:

- is **hard to update** (retrain to change a fact),
- can't easily **show provenance** (where did this answer come from?), and
- leads to **hallucinations** — fluent but wrong statements.

Earlier systems like REALM and ORQA had shown that retrieval helps for extractive QA. Lewis et al. (Facebook AI Research, UCL, NYU) asked: can we build a general-purpose recipe that adds retrieval to **generation** tasks, and train it end to end?

## Architecture

```mermaid
flowchart LR
    Q["Query x"] --> QE["Query encoder<br/>(BERT, DPR)"]
    QE -->|"maximum inner product search"| IDX[("Dense index<br/>21M Wikipedia passages")]
    IDX -->|"top-k passages z"| G["Generator<br/>BART-large"]
    Q --> G
    G --> Y["Output y"]
```

- **Retriever p(z|x):** **Dense Passage Retrieval (DPR)**, a bi-encoder. A BERT document encoder embeds every 100-word Wikipedia chunk (about 21M passages) offline; a BERT query encoder embeds the query at run time. Retrieval is **maximum inner product search (MIPS)** using FAISS.
- **Generator p(y|x, z):** **BART-large** (400M parameters), which takes the query concatenated with a retrieved passage and generates the output.
- The retrieved passages are treated as a **latent variable**: the model marginalises over the top-k (k = 5 or 10) passages.

## Two variants

- **RAG-Sequence:** the same retrieved passage is used to generate the whole output; probabilities are combined across passages at the sequence level.
- **RAG-Token:** a different passage can be used for each output token, so the generator can draw on several documents within one answer.

## Training

Retriever and generator are trained **jointly** on input/output pairs, with **no direct supervision** on which documents to retrieve — the model learns which passages help produce the right output. Only the **query encoder** and generator are fine-tuned; the **document encoder and index are kept fixed**, because re-embedding 21M passages during training would be too expensive (and the paper found it unnecessary for strong results).

> [!TIP] Knowledge you can hot-swap
> The paper demonstrates replacing the 2016 Wikipedia index with a 2018 one: the model answered questions about world leaders correctly for the new period without any retraining. Updating knowledge became a data operation, not a training run.

## Results reported

- **Open-domain QA:** new state of the art on Natural Questions, WebQuestions and CuratedTrec, and strong results on TriviaQA — beating both parametric-only models (T5) and extractive retrieve-and-read pipelines, while generating answers rather than extracting spans (so it can answer even when the exact answer string isn't in any passage).
- **Abstractive QA (MS MARCO) and Jeopardy question generation:** outputs judged **more factual and specific** than BART alone in human evaluation.
- **Fact verification (FEVER):** close to state-of-the-art pipelines that use extra supervision.
- Retrieval quality mattered: replacing dense retrieval with BM25 helped on FEVER (entity-heavy) but hurt elsewhere.

## Limitations noted

- Retrieval can still fetch irrelevant passages, and the generator may ignore or misuse retrieved evidence.
- A fixed index can contain biased or wrong information.
- The approach adds latency and infrastructure (an index, an encoder, a search step).

## What it changed

- Gave the industry the name and blueprint for **RAG**, now the standard way to ground LLMs in private or fresh data.
- Created the market for **vector databases** and embedding models (pgvector, Pinecone, Weaviate, Milvus, Elasticsearch/OpenSearch vector search).
- Later work extended it: better chunking, hybrid search (dense + BM25), rerankers (cross-encoders), query rewriting, multi-hop retrieval, agentic RAG and GraphRAG.

Note that modern "RAG" usually means something simpler than the paper: a frozen LLM API given retrieved chunks in its prompt, with no joint training.

## In your stack

A production RAG service in Spring Boot (e.g. with **Spring AI**) typically looks like:

1. **Ingestion pipeline:** extract documents → chunk (by headings/semantic boundaries, with overlap) → embed → store vectors plus metadata (tenant, ACL, source, version) in pgvector/Redis/Elasticsearch. Run it as a Kafka-driven pipeline so updates propagate.
2. **Query path:** embed the question → **hybrid retrieval** (vector + keyword) with **metadata filters for authorisation** → **rerank** → build a prompt with citations → call the LLM → stream the answer.
3. **Evaluation and observability:** track retrieval hit rate, groundedness, latency and token cost; log prompts and retrieved chunk IDs with trace IDs.

Common pitfalls: chunks that are too big or too small, ignoring access control in retrieval (data leaks across tenants), no eval set, and stale indexes.

> [!INTERVIEW]
> - *Why RAG instead of fine-tuning?* Fresh, updatable, citable knowledge without retraining; fine-tuning is better for style/format or behaviour.
> - *Parametric vs non-parametric memory?* Weights vs an external, searchable index.
> - *How do you enforce permissions in RAG?* Filter at retrieval time by tenant/ACL metadata; never rely on the prompt to hide data.
> - *How do you evaluate a RAG system?* Retrieval metrics (recall@k), answer groundedness/faithfulness, and task accuracy on a labelled set.

## Key takeaways

1. Pair a generator with a retriever to ground outputs in evidence.
2. Dense retrieval (bi-encoders + MIPS) scales to millions of passages.
3. Treat retrieval as a learnable component of the model.
4. Knowledge becomes updatable and auditable by changing the index.
5. Retrieval quality is the ceiling on answer quality.
