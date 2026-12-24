## What this tab does

Resume Content is for words: polishing bullets, tightening the summary, and strengthening action verbs. The hard rule — enforced structurally, not by trust — is that **no edit may introduce facts that were not already in your resume**.

With the local model connected, `@quantify-impact` rewrites run through real inference on your machine, then pass a digit-token gate that drops any rewrite inventing numbers or metrics. Without a model, a deterministic grammar pass still tightens punctuation and filler honestly.

## Good to know

- The summary *tighten* pass strips filler phrases (`results-driven`, `team player`…) — it never generates new claims.
- Sections the model cannot handle keep their original bullets, and the step trace says so openly.
