---
tldr: OpenAI found that language-model loss falls as a smooth **power law** in three things: model size (parameters), dataset size (tokens) and training compute — across more than seven orders of magnitude. Architecture details matter far less. The paper argued that, for a fixed compute budget, you should train **very large models on comparatively modest data and stop before convergence**. That logic drove the GPT-3 era; DeepMind's Chinchilla (2022) later revised the optimal data-to-parameter ratio.
---

## Why this paper exists

By 2019–2020, bigger Transformer language models kept getting better, but nobody had measured *how* performance scales or how to spend a compute budget wisely. Should you build a bigger model, train longer, or collect more data? Kaplan et al. trained many models (from thousands to over a billion parameters) and fitted empirical laws to the results.

## The main findings

**1. Performance depends strongly on scale, weakly on shape.** Test loss depends mostly on N (non-embedding parameters), D (dataset tokens) and C (compute). Depth vs width, number of attention heads and similar choices have small effects within a wide range.

**2. Smooth power laws.** When not bottlenecked by the other two factors, loss L follows:

```
L(N) ≈ (N_c / N)^α_N     α_N ≈ 0.076
L(D) ≈ (D_c / D)^α_D     α_D ≈ 0.095
L(C_min) ≈ (C_c / C_min)^α_C   α_C ≈ 0.050
```

On a log–log plot these are straight lines over many orders of magnitude — so you can **predict** the loss of a much larger model from small experiments.

```mermaid
flowchart LR
    C["More compute"] --> N["Bigger models (most of the budget)"]
    C --> B["Bigger batches"]
    C --> S["Slightly more steps"]
    N --> L["Lower loss — predictable power law"]
```

**3. Universality of overfitting.** Performance improves predictably as long as N and D grow together. If one is fixed, returns diminish. The paper suggested that each **8x** increase in model size needs only roughly a **5x** increase in data to avoid an overfitting penalty (data ∝ N^0.74).

**4. Larger models are more sample-efficient.** Big models reach the same loss with fewer optimisation steps and fewer data points than small ones.

**5. Convergence is inefficient.** For a fixed compute budget, the best result comes from training a **very large model and stopping significantly before convergence**, rather than training a smaller model to convergence.

**6. Compute allocation.** As compute grows, most of it should go into **model size** (N ∝ C^0.73), with smaller increases in batch size and very small increases in serial training steps.

**7. Transfer improves with test performance.** Loss on a different text distribution tracks loss on the training distribution with a roughly constant offset.

> [!TIP] Why this mattered for industry
> Power laws turned AI progress into an engineering-and-capital problem: if you can predict the gain from 10x more compute, you can justify building the cluster. This is the intellectual foundation for the scale-up race of the 2020s.

## Chinchilla's correction

DeepMind's *Training Compute-Optimal Large Language Models* (Hoffmann et al., 2022) re-ran the analysis with different learning-rate schedules and larger models. It found that **parameters and tokens should scale roughly equally** with compute — about **20 tokens per parameter** — meaning GPT-3-era models were undertrained. Their 70B-parameter Chinchilla, trained on 1.4T tokens, outperformed much larger models like the 280B Gopher.

Since then, practice has shifted again: because **inference** cost depends on model size, teams often train smaller models on far more tokens than "compute-optimal" (e.g. Llama models trained on trillions of tokens), trading training compute for cheaper serving.

## Limitations

- Laws describe **loss**, not specific capabilities; some abilities appear to emerge more abruptly on certain benchmarks (though this is debated and partly an artefact of metrics).
- They assume a fixed data distribution and enough high-quality data — data quality and availability became the bottleneck later.
- Laws must eventually flatten (loss can't go below the entropy of language).

## What it changed

- Justified GPT-3 (175B parameters) and the move to massive compute investments.
- Made **scaling experiments** standard practice: fit small runs, extrapolate, then train once at scale.
- Shaped hardware planning, data-collection strategy, and the later focus on inference-time compute (reasoning models that "think longer").

## In your stack

- **Model choice is a cost curve.** Bigger models give predictably better quality but cost more per token and add latency. Route simple tasks to small models and hard ones to large models.
- **Distilled/small models** trained on lots of data are why fast, cheap models are viable for classification, extraction and routing in backend services.
- **Evaluate on your data.** Scaling laws predict average loss, not your domain's accuracy; build an eval set before choosing a model.
- **Inference-time scaling:** letting a model reason longer is another knob, trading latency for quality — useful for offline batch jobs, less so for synchronous APIs.

> [!INTERVIEW]
> - *What are neural scaling laws?* Loss decreases as a power law in parameters, data and compute.
> - *Kaplan vs Chinchilla?* Kaplan favoured bigger models on less data; Chinchilla showed roughly equal scaling (~20 tokens/param).
> - *Why do companies train small models on more data than compute-optimal?* Inference cost dominates at scale.

## Key takeaways

1. LM quality improves smoothly and predictably with scale.
2. Size, data and compute matter far more than architectural tweaks.
3. Predict large runs from small experiments.
4. The optimal split between parameters and data was revised by Chinchilla.
5. Inference cost now shapes how models are trained and chosen.
