---
tldr: The Transformer replaced recurrence with **self-attention**: every token looks at every other token in one parallel step, weighting them by learned relevance (`softmax(QKᵀ/√d)·V`). With **multi-head attention**, **positional encodings**, residual connections and layer norm, it beat state-of-the-art translation models while training far faster on GPUs. Every modern LLM — GPT, Claude, Gemini, Llama — is built on this architecture.
---

## Why this paper exists

In 2017, sequence tasks like translation were dominated by **recurrent neural networks** (LSTMs, GRUs), often with attention bolted on. RNNs process tokens **one at a time**: the hidden state at step t depends on step t−1. That has two problems:

1. **No parallelism within a sequence** — training is slow on GPUs that love parallel work.
2. **Long-range dependencies are hard** — information from early tokens must survive many steps.

Convolutional approaches (ConvS2S, ByteNet) improved parallelism, but relating distant positions still took many layers. The paper's bet: **drop recurrence and convolution entirely and use only attention.**

## Attention, simply

Think of attention as a **soft dictionary lookup**:

- Each token produces a **query** (what am I looking for?), a **key** (what do I contain?) and a **value** (what do I pass on?), via learned linear projections.
- A token's output is a weighted average of all values, where weights come from how well its query matches each key.

**Scaled dot-product attention:**

```
Attention(Q, K, V) = softmax( Q·Kᵀ / √d_k ) · V
```

Dividing by √d_k keeps dot products from growing too large, which would push softmax into regions with tiny gradients.

> [!TIP] Why this is a big deal
> In one layer, every token can directly use information from every other token — a path length of 1 between any two positions, versus up to n for an RNN. And the whole computation is matrix multiplication, which GPUs do extremely well.

## Multi-head attention

Instead of one attention function, the model runs **h = 8 heads** in parallel, each with its own projections into a smaller dimension (d_model = 512, so 64 per head). Each head can learn a different relationship — syntax, coreference, nearby words — and outputs are concatenated and projected.

## The architecture

```mermaid
flowchart TB
    subgraph Enc["Encoder × 6"]
      E1["Multi-head self-attention"] --> E2["Add & LayerNorm"] --> E3["Feed-forward"] --> E4["Add & LayerNorm"]
    end
    subgraph Dec["Decoder × 6"]
      D1["Masked multi-head self-attention"] --> D2["Add & Norm"] --> D3["Cross-attention over encoder output"] --> D4["Add & Norm"] --> D5["Feed-forward"] --> D6["Add & Norm"]
    end
    In["Input tokens + positional encoding"] --> Enc
    Out["Previous output tokens + positional encoding"] --> Dec
    Enc --> D3
    Dec --> Lin["Linear + softmax → next-token probabilities"]
```

- **Encoder:** 6 identical layers, each with self-attention and a position-wise feed-forward network (two linear layers with ReLU, inner size 2048), each wrapped in a **residual connection** and **layer normalisation**.
- **Decoder:** 6 layers with **masked** self-attention (a token can't look at future tokens), **encoder-decoder attention** (queries from the decoder, keys/values from the encoder), and a feed-forward network.
- **Positional encoding:** attention has no notion of order, so sinusoidal signals of different frequencies are added to token embeddings to encode position. (Learned embeddings worked about as well.)
- **Embeddings** share weights with the output projection.

## Training and results

- Trained on WMT 2014 English–German (about 4.5M sentence pairs) and English–French (36M).
- 8 NVIDIA P100 GPUs: the base model trained in **12 hours**, the big model in **3.5 days**.
- Adam optimiser with a **warm-up** learning-rate schedule, dropout and **label smoothing**.
- **BLEU 28.4** on English–German (over 2 points better than previous best, including ensembles) and **41.8** on English–French as a single model, at a fraction of the training cost of earlier models.
- Also worked on English constituency parsing with little task-specific tuning, showing generality.

## Why self-attention: the comparison

| Layer type | Complexity per layer | Sequential ops | Max path length |
|---|---|---|---|
| Self-attention | O(n²·d) | O(1) | O(1) |
| Recurrent | O(n·d²) | O(n) | O(n) |
| Convolutional | O(k·n·d²) | O(1) | O(log_k n) |

The **O(n²)** cost in sequence length is attention's main weakness — the root of today's context-length limits and the motivation for FlashAttention, sparse attention and other optimisations.

## What it changed

- **BERT** (2018, encoder-only) and **GPT** (2018, decoder-only) took the architecture and pre-trained it on huge text corpora. Decoder-only Transformers became the basis of today's LLMs.
- Vision Transformers, speech models, protein folding (AlphaFold 2 uses attention), and multimodal models all build on it.
- Hardware and infra (GPUs/TPUs, KV caches, inference servers) evolved around attention's compute pattern.

## In your stack

- **Context window and cost:** prompt tokens all attend to each other, so long prompts cost more compute and latency. Keep RAG context focused.
- **KV cache:** during generation, the model caches keys/values for previous tokens; that's why the first token (prefill) is slower than subsequent ones, and why streaming responses (SSE in Spring AI) improve perceived latency.
- **Embeddings** for semantic search come from Transformer encoders; vector stores (pgvector, Redis, Elasticsearch) index them.
- **Positional limits:** models degrade when information is buried mid-context ("lost in the middle"); put key instructions and evidence near the start or end.

> [!INTERVIEW]
> - *Why did Transformers replace RNNs?* Parallel training and constant path length between tokens.
> - *What do Q, K and V represent?* Query: what a token seeks; key: what it offers for matching; value: what it contributes.
> - *Why is attention O(n²)?* Every token attends to every other token.
> - *Why positional encodings?* Self-attention is permutation-invariant; order must be injected.

## Key takeaways

1. Attention lets every token use every other token directly.
2. Removing recurrence makes training massively parallel.
3. Multi-head attention learns many relationships at once.
4. Residuals, layer norm and positional encodings make deep stacks trainable and order-aware.
5. The quadratic cost in sequence length is the architecture's key limitation.
