---
tldr: Serving LLMs is a distributed-systems problem with unusual physics. Each request has a compute-heavy **prefill** (process the prompt) and a memory-bound **decode** (one token at a time, reading the **KV cache**). Throughput comes from **continuous batching**, efficient **KV cache management (PagedAttention)**, **prefix caching**, **quantization** and **speculative decoding**; latency is measured as **TTFT** and **TPOT**. Cost scales with tokens — design prompts and routing accordingly.
---

## The two phases

```mermaid
flowchart LR
    P["Prompt tokens"] --> PF["Prefill<br/>all prompt tokens in parallel<br/>compute-bound → builds KV cache"]
    PF --> D["Decode loop<br/>1 token per step, reads whole KV cache<br/>memory-bandwidth-bound"]
    D -->|"stream tokens"| C["Client (SSE)"]
    D --> D
```

- **Prefill:** processes the prompt; cost grows with prompt length (attention is quadratic in sequence length, see [Transformers](#/paper/attention)). Determines **time to first token (TTFT)**.
- **Decode:** generates tokens one by one; each step reads model weights and the KV cache. Determines **time per output token (TPOT)** / inter-token latency.
- **KV cache:** keys and values for every previous token in every layer — large and growing. GPU memory for the KV cache limits how many requests can run concurrently.

## Throughput techniques

- **Continuous (iteration-level) batching:** add new requests and remove finished ones at each decode step, instead of waiting for a whole batch to finish. Keeps GPUs busy with variable-length outputs.
- **PagedAttention:** store the KV cache in non-contiguous blocks to eliminate fragmentation and enable sharing ([vLLM](#/paper/vllm)).
- **Prefix caching:** reuse the KV cache for shared prompt prefixes (system prompt, few-shot examples, documents). Hosted APIs expose this as **prompt caching** with lower prices for cached input tokens.
- **Quantization:** store weights (and sometimes KV cache) in 8-bit or 4-bit formats (INT8, FP8, AWQ, GPTQ) — less memory, faster memory-bound decode, small quality cost.
- **Speculative decoding:** a small draft model proposes several tokens; the big model verifies them in one pass — same output distribution, fewer expensive steps.
- **Parallelism:** **tensor parallelism** (split layers across GPUs), **pipeline parallelism** (split layers into stages), **expert parallelism** for mixture-of-experts models.
- **Disaggregated prefill/decode:** run the two phases on different GPU pools to optimise each.

> [!TIP] Memory, not FLOPs, usually limits decode
> Decoding one token touches every weight once. Throughput comes from amortising that memory traffic over many concurrent sequences — which is why batching and KV cache efficiency dominate serving performance.

## Latency and cost levers for application engineers

| Lever | Effect |
|---|---|
| Shorter prompts / focused RAG context | Lower TTFT and cost |
| Stable prefix at the start of prompts | Prefix-cache hits |
| Cap `max_tokens`; ask for concise/structured output | Lower TPOT total and cost |
| Smaller model for easy tasks (routing) | Large cost savings |
| Streaming (SSE) | Better perceived latency |
| Batch APIs for offline jobs | Lower price, higher latency |
| Semantic caching of answers | Avoid repeat calls (careful with correctness) |

Scale: see [scaling laws](#/paper/scaling-laws) on why bigger models cost more per token; [LoRA](#/paper/lora) for serving many fine-tuned variants on one base model.

## Reliability for LLM-backed services

- **Timeouts and streaming deadlines;** generation can be long.
- **Retries with idempotency** for side-effecting tool calls.
- **Rate limits and quotas** per tenant (token-based, not just request-based).
- **Fallback models/providers** for outages.
- **Observability:** tokens in/out, TTFT, TPOT, cost per request, errors, cache hit rate — with trace IDs linking prompts, retrieval and tool calls.

## In your stack

- **Spring AI** `ChatClient` against OpenAI/Anthropic/Bedrock/Vertex or a self-hosted **vLLM** (OpenAI-compatible); stream with `Flux<String>` over SSE.
- **Self-hosting decision:** steady high volume, data residency, or fine-tuned open models → self-host (vLLM/TGI on GPUs, Kubernetes with GPU node pools); spiky or low volume → hosted APIs.
- **Capacity math:** tokens/sec per GPU at target latency × concurrency; KV cache memory ≈ 2 × layers × KV heads × head_dim × bytes per value × tokens in flight.

> [!INTERVIEW]
> - *Prefill vs decode?* Parallel prompt processing (compute-bound) vs sequential token generation (memory-bound).
> - *What is the KV cache and why does it matter?* Stored attention keys/values; dominates memory and limits batch size.
> - *How do you reduce LLM latency and cost in a product?* Prompt size, prefix caching, model routing, streaming, max tokens, batching.
> - *What is continuous batching?* Per-step batch membership changes to keep GPUs utilised.

## Key takeaways

1. LLM serving = prefill (compute) + decode (memory bandwidth).
2. KV cache management determines concurrency and throughput.
3. Continuous batching, prefix caching, quantization and speculative decoding are the main levers.
4. Measure TTFT, TPOT, tokens and cost per request.
5. Application design (prompts, routing, caching) is the cheapest optimisation.
