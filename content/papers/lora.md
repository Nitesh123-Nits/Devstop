---
tldr: Fine-tuning every weight of a huge model is expensive to train, store and serve. **LoRA** freezes the pre-trained weights and learns a small **low-rank update** `ΔW = B·A` for selected weight matrices. With rank as low as 1–8, it matches full fine-tuning quality on many tasks while training **orders of magnitude fewer parameters**, adds **no inference latency** (the update can be merged), and lets one base model serve many cheap task-specific adapters.
---

## Why this paper exists

Adapting a pre-trained model to a task traditionally meant **full fine-tuning**: update all parameters. For GPT-3 (175B parameters), every fine-tuned copy is another 175B-parameter model to store and serve. Existing parameter-efficient methods had drawbacks:

- **Adapter layers** inserted extra layers, adding **inference latency** (they're sequential).
- **Prefix/prompt tuning** consumed part of the context window and was harder to optimise.

Hu et al. (Microsoft) hypothesised that the **change** in weights during adaptation has a low **intrinsic rank** — you don't need a full-rank update to specialise a model.

## The method

For a pre-trained weight matrix `W₀ ∈ ℝ^(d×k)`, LoRA represents the update as:

```
W = W₀ + ΔW = W₀ + B·A      where B ∈ ℝ^(d×r), A ∈ ℝ^(r×k), r ≪ min(d, k)
h = W₀·x + (α/r)·B·A·x
```

- `W₀` is **frozen**; only `A` and `B` are trained.
- `A` is initialised randomly (Gaussian), `B` to **zero**, so training starts exactly from the pre-trained model.
- A scaling factor `α/r` keeps tuning stable across ranks.
- In the paper, LoRA was mainly applied to the **attention projection matrices** (query and value, `W_q` and `W_v`).

```mermaid
flowchart LR
    X["input x"] --> W0["Frozen W₀ (d×k)"]
    X --> A["A (r×k) — trainable"] --> B["B (d×r) — trainable"]
    W0 --> S(("+"))
    B --> S
    S --> H["output h"]
```

**No added latency:** at deployment, compute `W = W₀ + BA` once and use it like a normal weight. To switch tasks, subtract `BA` and add another `B'A'` — or keep the base model loaded and swap small adapters.

> [!TIP] Learn the delta, not the model
> Adaptation lives in a small subspace. Training only a low-rank delta cuts memory, storage and switching costs by orders of magnitude without hurting quality.

## Results reported

- **GPT-3 175B:** LoRA reduced trainable parameters by about **10,000×** and GPU memory for training by about **3×** compared with full fine-tuning (no optimizer states for frozen weights), while matching or exceeding fine-tuning quality on WikiSQL, MultiNLI and SAMSum. A checkpoint shrank from roughly **350 GB to ~35 MB**.
- **RoBERTa and DeBERTa on GLUE, GPT-2 on generation tasks:** competitive with or better than full fine-tuning and adapters, with far fewer parameters.
- **Very small ranks work:** r = 1 or 2 already performed well for adapting `W_q` and `W_v` on GPT-3; increasing rank gave diminishing returns.
- **Analysis:** the learned `ΔW` amplifies directions in `W₀` that weren't emphasised — task-specific features — supporting the low-rank hypothesis.

## Trade-offs

- Batching requests for **different adapters** in one forward pass needs care (later solved by systems like S-LoRA and vLLM's multi-LoRA serving).
- Which matrices to adapt and what rank to use are hyperparameters.
- LoRA changes behaviour and style well; injecting large amounts of **new factual knowledge** is often better done with retrieval ([RAG](#/paper/rag)).

## What it changed

- Became the default way to fine-tune open models (Llama, Mistral, etc.) via Hugging Face **PEFT**.
- **QLoRA** (2023) combined LoRA with 4-bit quantised base models, making fine-tuning of large models possible on a single GPU.
- Spread to diffusion models (Stable Diffusion LoRAs) and **multi-LoRA serving**: one base model, thousands of tenant-specific adapters.

## In your stack

- **Prompting/RAG first, fine-tune second.** Fine-tune (with LoRA) when you need consistent format, tone, domain language or a smaller cheaper model to match a bigger one on a narrow task (classification, extraction).
- **Multi-tenant AI products:** a per-customer LoRA adapter on a shared base model is far cheaper than per-customer models.
- **Serving:** vLLM and similar servers can host many adapters dynamically; route requests with the adapter ID.
- **Evaluate** before and after on a held-out set; track adapter versions like any other artifact.

> [!INTERVIEW]
> - *How does LoRA work?* Freeze W₀, learn low-rank B·A; merge for zero-latency inference.
> - *Why does it save so much memory?* No gradients or optimizer state for frozen weights; tiny trainable matrices.
> - *Fine-tuning vs RAG?* Behaviour/format/style and narrow skills vs fresh, citable knowledge.

## Key takeaways

1. Adaptation updates have low intrinsic rank.
2. Train a small delta, keep the base frozen.
3. Merging gives zero extra inference latency.
4. Tiny adapters make per-task and per-tenant customisation cheap.
5. Use retrieval for knowledge, LoRA for behaviour.
