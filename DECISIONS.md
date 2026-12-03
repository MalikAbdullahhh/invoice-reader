# Decisions

**The model reads, code decides.** The prompt says to copy every number exactly as printed and never recalculate. If the model "helpfully" fixed a wrong total, the checks would have nothing to catch. All approval logic is in public/checks.js, about 150 lines of plain JS that anyone can read.

**Synthetic invoices, not real ones.** Real invoices carry other people's data. A generator also gives exact ground truth, including where a mistake was planted. The cost: generated invoices are cleaner than real ones. On clean renders the reader made no mistakes at all, which made the first eval useless for judging the checks.

**So I added rough photos.** Every invoice also gets a deliberately bad phone photo: steep angle, a shadow across the page, glare, blur, small size, heavy JPEG compression. That's where the reader starts misreading, and where the checks and the second read earn their place. Both sets are reported separately, so the clean result can't hide the rough one.

**A second model, not a second run of the same model.** At temperature 0, the same model tends to repeat its own misreading. A different model (Mistral Small 3.1) fails in different places. On clean images it caused the only false alarms: it misread one date on one invoice in all 3 runs. I kept it anyway, because on rough photos it caught every misread date that the arithmetic missed.

**Why Llama 4 Scout reads first.** I tried three vision models on Workers AI. Gemma 4 26B took 27 to 43 seconds per invoice on the first two, so I dropped it. Of the other two, Scout read every field of the clean set right; Mistral Small 3.1 got every field right on 92% of clean reads.

**Money is compared to the cent.** A tax line may be 0.02 off because of rounding; anything beyond that is a failed check. Wrong is wrong, even by one rupee.

**Failed API calls are not scored.** Some eval requests failed when the free daily AI allowance ran out. They are listed in results/SUMMARY.md and re-run with `node scripts/eval.mjs --set rough --only K`, never counted as reads.

**What's stored.** Outcome only: approved or not, which checks failed, and the time. No image and no extracted text.
