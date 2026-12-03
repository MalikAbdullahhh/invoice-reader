# Recount: invoice photo in, checked data out

**Live:** https://invoices.abdullahmalik.work

A vision model reads an invoice into JSON. Plain code then checks it: every line's quantity × price, the lines against the subtotal, the total, the tax rate, the dates and the required fields. A second, different model reads the same image separately, and the two reads must agree. If every check passes and the reads agree, the invoice is approved. Anything else goes to a human, with the reason written out.

The model never decides anything. It is told to copy numbers exactly as printed, even when they're wrong, so the checks can see the mistake.

## Results

25 made-up invoices (5 layouts, 6 currencies, 10 with one planted mistake), each as a clean image and as a deliberately rough phone photo (steep angle, shadow, glare, blur, heavy JPEG compression). Every invoice is read 3 times.

| | Wrong data approved | Planted mistakes sent to a human |
|---|---|---|
| Read only (accept whatever the model says) | every planted mistake, plus every misread | none |
| Read + checks | 0 on clean images; on rough photos, misread dates got through | all but one on rough photos |
| **Read twice + checks (live)** | **0** | **all** |

The exact counts, field accuracy per model and every read that slipped through are in [results/SUMMARY.md](results/SUMMARY.md). Every model reply is in [results/runs/](results/runs/).

What the numbers say:
- On clean images, Llama 4 Scout read every field of every invoice correctly. There, the checks alone are enough.
- On rough photos, most reads get at least one field wrong. Arithmetic catches misread amounts, but a misread date or invoice number breaks no arithmetic. The second model catches those.
- The price of the second read: a few correct reads go to a human because the two models disagree, and the slower model sets the time (about 10 s per invoice).

## How it works

- [src/read.ts](src/read.ts): the prompt and the model call. Llama 4 Scout (`@cf/meta/llama-4-scout-17b-16e-instruct`) and Mistral Small 3.1 (`@cf/mistralai/mistral-small-3.1-24b-instruct`) on Workers AI.
- [public/checks.js](public/checks.js): every check and the decision, in plain JS. The page imports the same file, so when you edit a number in the demo, the checks re-run in your browser.
- [src/index.ts](src/index.ts): the Worker. Rate limit, daily cap, and a log of outcomes only (approved or not, which checks failed, time). No image and no extracted text is stored.

## The test set

[scripts/gen_invoices.py](scripts/gen_invoices.py) writes 25 invoices as HTML, renders them with headless Chrome, and gives 8 a phone-photo treatment. [scripts/roughen.py](scripts/roughen.py) makes the rough copies. [testset/truth.json](testset/truth.json) records what is printed on each page, including the planted mistake, and that is what the reads are graded against. Every business on them is made up, and every page says "sample invoice" in the footer.

```bash
npm install
wrangler d1 execute invoice-reader --local --file schema.sql
printf 'EVAL_KEY=any-secret\n' > .dev.vars
wrangler dev --port 8791
python3 scripts/gen_invoices.py && python3 scripts/roughen.py   # the test set (already in the repo)
node scripts/eval.mjs --set clean && node scripts/eval.mjs --set rough
node scripts/score.mjs                                          # results/SUMMARY.md + public/eval.json
```

## Limits

Not tested on multi-page invoices, Urdu or Arabic text, or real customer invoices. A wrong value that both models misread the same way, and that breaks no arithmetic (a vendor name, say), would be approved. Vision models are expensive on Workers AI's free tier, so the page shows saved test reads for the samples and reads live only when you upload or press "Read it live".

## Decisions

See [DECISIONS.md](DECISIONS.md).

## License

MIT
