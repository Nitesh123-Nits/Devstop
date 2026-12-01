---
tldr: LLM serving throughput is limited by memory for the **KV cache**, and existing systems wasted 60–80% of it through fragmentation and over-reservation. **PagedAttention** stores the KV cache in fixed-size **blocks** that need not be contiguous — like virtual memory pages in an OS — with a block table per sequence and **copy-on-write sharing**. **vLLM**, built on it, achieved **2–4× higher throughput** than prior state-of-the-art systems at the same latency, and became the most widely used open-source LLM inference engine.
---

## Why this paper exists

Serving an LLM is expensive: each GPU is costly and the goal is to batch as many requests as possible. Generation has two phases:

- **Prefill:** process the prompt in parallel (compute-bound).
- **Decode:** generate one token at a time, each step reading the **key and value tensors (KV cache)** of all previous tokens (memory-bound).

The KV cache is large — for a 13B model, roughly **800 KB per token**, so one 2,048-token sequence can need over a gigabyte — and it **grows dynamically** as tokens are generated, to an unknown final length.

Existing systems (e.g. FasterTransformer, Orca) stored each request's KV cache in a **contiguous** chunk pre-allocated for the **maximum possible length**. That causes:

- **Reservation waste:** memory reserved for tokens not yet (or never) generated.
- **Internal fragmentation:** sequences ending early leave unused reserved space.
- **External fragmentation:** gaps between allocations that can't be used.

Kwon et al. measured that only **20–38%** of KV cache memory held actual token states in existing systems. Less usable memory → smaller batches → lower throughput.

## PagedAttention

```mermaid
flowchart LR
    subgraph Logical["Sequence's logical KV blocks"]
      L0["block 0: tokens 0–15"] --> L1["block 1: tokens 16–31"] --> L2["block 2: tokens 32–…"]
    end
    BT["Block table"] 
    subgraph Physical["GPU physical KV blocks (non-contiguous)"]
      P7["physical 7"]
      P1["physical 1"]
      P3["physical 3"]
    end
    L0 -.-> BT -.-> P7
    L1 -.-> P1
    L2 -.-> P3
```

- The KV cache is divided into fixed-size **blocks** (e.g. 16 tokens each).
- Each sequence has a **block table** mapping its **logical blocks** to **physical blocks** anywhere in GPU memory — exactly like OS page tables mapping virtual pages to physical frames.
- The attention kernel is modified to **fetch keys and values block by block** using the table, so blocks don't need to be contiguous.
- Blocks are allocated **on demand** as the sequence grows. Waste is limited to the last partially filled block per sequence — under 4% in their measurements.

> [!TIP] Old OS ideas, new hardware
> Paging solved memory fragmentation for processes decades ago. Applying the same indirection to the KV cache turned GPU memory from mostly wasted to mostly used.

## Sharing: copy-on-write

Because blocks are referenced through tables, sequences can **share** physical blocks:

- **Parallel sampling / beam search:** multiple outputs for one prompt share the prompt's KV blocks. When a shared block must be modified, it's copied first (**copy-on-write**), tracked with reference counts.
- **Shared prefixes:** common system prompts can be cached and shared across requests (the basis of **prefix caching**).

This cut memory use for parallel sampling and beam search substantially (the paper reports up to ~55% savings for beam search), translating into higher throughput.

## Scheduling and preemption

vLLM uses **iteration-level (continuous) batching** — adding and removing sequences from the batch at every decoding step (from Orca) — plus its own memory management:

- When GPU memory runs out, vLLM **preempts** sequences (all-or-nothing per sequence group, first-come-first-served).
- Preempted KV blocks are either **swapped** to CPU memory or **recomputed** later (recomputation is often cheaper for short sequences).
- Distributed execution supports **tensor parallelism** with a centralised scheduler and a shared block manager across GPU workers.

## Results reported

Across models (OPT 13B–175B, LLaMA 13B) and workloads (ShareGPT, Alpaca traces), vLLM sustained **2–4×** higher request rates than FasterTransformer and Orca at similar latency, with larger gains for longer sequences, larger models, and complex decoding (parallel sampling, beam search). Compared with Hugging Face Transformers baselines, the open-source release reported much larger throughput gains.

## What it changed

- **vLLM** became the de facto open-source inference server (OpenAI-compatible API, continuous batching, prefix caching, multi-LoRA, quantization, speculative decoding).
- PagedAttention-style KV management was adopted by **TensorRT-LLM**, **Hugging Face TGI**, **SGLang** (RadixAttention for prefix sharing) and others.
- Made "tokens per second per GPU" a core cost metric for AI platforms.

## In your stack

- **Self-hosting open models:** run vLLM (or TGI/SGLang) behind your Spring Boot services with an OpenAI-compatible client (Spring AI works against it).
- **Throughput vs latency knobs:** max batch size, max sequences, max model length; long max lengths reduce batch capacity.
- **Prefix caching:** keep stable system prompts and few-shot examples at the start of prompts so they're shared — lower cost and time-to-first-token. Many hosted APIs offer explicit prompt caching too.
- **Measure TTFT (time to first token) and TPOT (time per output token)** separately; prefill and decode have different bottlenecks.
- **Capacity planning:** KV cache memory = layers × 2 × heads × head_dim × bytes × tokens in flight — long contexts and many concurrent users eat GPU memory fast.

> [!INTERVIEW]
> - *Why is LLM serving memory-bound?* Decoding reads the growing KV cache every step; batch size is limited by KV memory.
> - *What problem does PagedAttention solve?* Fragmentation and over-reservation of contiguous KV cache allocations.
> - *How does copy-on-write help?* Shared prompt blocks across parallel samples/beams; copy only when modified.
> - *What is continuous batching?* Adding/removing requests at each decode step instead of waiting for a whole batch to finish.

## Key takeaways

1. KV cache memory is the bottleneck of LLM serving throughput.
2. Paging the KV cache eliminates most fragmentation.
3. Block tables enable sharing and copy-on-write.
4. Continuous batching plus smart preemption maximises GPU utilisation.
5. Classic OS techniques transfer powerfully to AI infrastructure.
