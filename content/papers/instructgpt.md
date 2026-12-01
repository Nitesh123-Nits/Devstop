---
tldr: Large language models trained to predict the next token aren't trained to be **helpful, honest and harmless** — they continue text rather than follow instructions. InstructGPT aligns GPT-3 with **reinforcement learning from human feedback (RLHF)**: supervised fine-tuning on human demonstrations, a **reward model** trained on human rankings, then **PPO** optimisation against that reward. Labelers preferred outputs from a **1.3B** InstructGPT model over the **175B** GPT-3. This recipe led directly to ChatGPT.
---

## Why this paper exists

GPT-3 could do impressive things with clever prompts, but it often:
- ignored instructions or answered a different question,
- made up facts,
- produced toxic or biased text,
- needed few-shot examples to behave.

The reason: the training objective (predict the next token of internet text) is **misaligned** with the user's goal (follow my instructions helpfully and safely). Ouyang et al. (OpenAI) set out to fine-tune models to follow a broad range of written instructions using human feedback.

## The three-step method

```mermaid
flowchart LR
    S1["1. SFT<br/>Labelers write ideal answers to prompts →<br/>supervised fine-tuning of GPT-3"] --> S2["2. Reward model<br/>Labelers rank several model outputs →<br/>train RM to predict preferences"]
    S2 --> S3["3. RL with PPO<br/>Optimise the policy to maximise RM reward,<br/>with a KL penalty to stay near SFT"]
```

**Step 1 — Supervised fine-tuning (SFT).** About 40 hired labelers wrote demonstrations of desired behaviour for prompts (many from the OpenAI API, plus labeler-written ones). GPT-3 was fine-tuned on this dataset (roughly 13k prompts).

**Step 2 — Reward model (RM).** For each prompt, the model generated several outputs (4 to 9); labelers **ranked** them. A 6B-parameter model was trained to predict which output humans prefer, producing a scalar reward. Rankings are cheaper and more consistent than writing perfect answers.

**Step 3 — Reinforcement learning (PPO).** The SFT model is optimised with Proximal Policy Optimisation to maximise the RM's reward. A **per-token KL penalty** against the SFT model stops it from drifting into gibberish that games the reward model. A variant, **PPO-ptx**, mixes in pre-training gradients to reduce regressions on public NLP benchmarks (the "alignment tax").

> [!TIP] Rankings are a scalable signal
> It's hard to write the perfect answer but easy to say which of two answers is better. Turning comparisons into a learned reward lets a small amount of human judgement steer a huge model.

## Results reported

- Labelers preferred **1.3B InstructGPT** outputs over **175B GPT-3** outputs, despite 100× fewer parameters; the 175B InstructGPT was preferred over 175B GPT-3 about **85%** of the time (and ~71% vs few-shot prompted GPT-3).
- **Truthfulness improved:** on TruthfulQA, InstructGPT gave truthful and informative answers about twice as often as GPT-3; hallucination in closed-domain tasks dropped (from about 41% to 21%).
- **Toxicity:** about 25% fewer toxic outputs when prompted to be respectful; **no significant improvement on bias** benchmarks.
- **Generalisation:** it followed instructions in settings rarely seen in fine-tuning data (e.g. code, non-English prompts), though less reliably.
- **Limitations:** still makes simple mistakes, follows harmful instructions if asked, can be overly hedging, and alignment reflects the preferences of specific labelers and researchers — not humanity broadly.

## What it changed

- **ChatGPT** (late 2022) used the same RLHF recipe on a chat-formatted model.
- RLHF became standard for chat models; later variants include **Constitutional AI / RLAIF** (AI feedback guided by principles, from Anthropic) and **DPO** (Direct Preference Optimization, 2023), which skips the explicit reward model and RL loop.
- Shifted the industry's view: post-training and alignment matter as much as model size for usefulness.

## In your stack

- **Why instructions work:** modern chat models are instruction-tuned; clear system prompts, explicit constraints and output formats leverage this training.
- **Preference data is gold:** log user feedback (thumbs up/down, edits, chosen suggestions) in your AI features; it powers evaluation and future fine-tuning (DPO on open models).
- **Reward hacking has an analogue in your evals:** if you optimise prompts against a single automated metric, you can overfit to it. Use multiple evals and human review.
- **Alignment ≠ guaranteed safety:** still validate model outputs (schemas, guardrails, permission checks) before acting on them in backend systems.

> [!INTERVIEW]
> - *Explain RLHF.* SFT on demonstrations, train a reward model from human rankings, optimise the policy with PPO plus a KL penalty.
> - *Why the KL penalty?* Prevent reward hacking and drifting away from fluent, sensible text.
> - *RLHF vs DPO?* DPO optimises directly on preference pairs without a separate reward model or RL loop.
> - *Why did a 1.3B model beat 175B GPT-3?* Alignment to the user's intent matters more for perceived quality than raw scale.

## Key takeaways

1. Next-token prediction isn't the same as following instructions.
2. SFT → reward model → PPO is the classic RLHF recipe.
3. Human comparisons are a scalable training signal.
4. Alignment greatly improves usefulness, but not all safety problems.
5. Post-training is as important as pre-training for real products.
