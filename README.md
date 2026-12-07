# Recount: AI invoice reader that extracts invoice data to checked JSON

**Live demo:** https://invoices.abdullahmalik.work

An open-source AI invoice reader: a vision model extracts invoice data to JSON, plain code checks the maths and dates, a second model reads it again, and anything that doesn't match goes to a human. Built by [Abdullah Malik](https://abdullahmalik.work) at [Fluxwright](https://www.fluxwright.co).

![Recount: an AI invoice reader that checks its own work](public/og.png)

A vision model reads an invoice into JSON. Plain code then checks it: every line's quantity × price, the lines against the subtotal, the total, the tax rate, the dates and the required fields. A second, different model reads the same image separately, and the two reads must agree. If every check passes and the reads agree, the invoice is approved. Anything else goes to a human, with the reason written out.

The model never decides anything. It is told to copy numbers exactly as printed, even when they're wrong, so the checks can see the mistake.

## Features

- Vision model reads the invoice into JSON (vendor, number, dates, currency, lines, totals, tax)
- Plain-code checks: line maths, subtotal, total, tax rate, dates, required fields
- Second, different model reads the same image; the two reads must agree
- Anything that fails goes to a human with the reason written out
- Edit a value in the demo and the checks re-run in the browser
- Image and extracted text are not stored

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

## FAQ

**What is Recount?**  
Recount is an AI invoice reader built by Abdullah Malik at Fluxwright. It turns an invoice photo or scan into checked JSON: a vision model (Llama 4 Scout) reads it, plain code checks every line, the totals, the tax rate and the dates, and a second model (Mistral Small 3.1) reads it again. It runs on Cloudflare Workers AI.

**How do you extract invoice data to JSON with an LLM?**  
The vision model is told to copy every field exactly as printed (vendor, invoice number, dates, currency, line items, subtotal, discount, tax, shipping, total), even when the invoice is wrong. The JSON then goes through checks written in plain JavaScript, so a misread number usually stops adding up and gets caught instead of reaching your books.

**How accurate is it compared with invoice OCR?**  
On 25 made-up test invoices, each read 3 times, the live setup (two reads plus checks) approved 0 wrong values and sent every invoice with a planted mistake to a human. On clean images Llama 4 Scout read every field correctly; on rough phone photos most reads got at least one field wrong, which is why the checks and the second read exist.

**Why not let the AI check the maths?**  
Because it doesn't need to. Adding up lines is exactly what ordinary code does perfectly. The model is only asked to copy what it sees. If it misreads a number, the arithmetic usually stops adding up, and that is caught.

**Why read it twice with two different models?**  
Some misreads still add up: a wrong invoice number or date breaks no arithmetic. A second model reading separately rarely makes the same mistake, so disagreement is a cheap signal to ask a human.

**What happens to my photo?**  
It is sent to the two models, the result comes back to your browser, and that's it. The image and the extracted text are not stored. Only whether it was approved, which checks failed, and how long it took are logged.

**Are the test invoices real?**  
No. All 25 are generated by a script in the repo, with made-up businesses and a "sample invoice" line on every page, so there is no customer data anywhere. The script also records exactly what is printed, which is what the reads are graded against.

**What can't it do?**  
It hasn't been tested on multi-page invoices, Urdu or Arabic text, or very blurry photos. A clean invoice with a wrong vendor name would pass the checks if both models misread it the same way. That's the case a human spot-check is for.

**Can it put the data into my accounting software?**  
This demo stops at checked JSON. Sending approved invoices to QuickBooks, Xero, Zoho Books or a Google Sheet, and the rest to a review queue, is the next step and is a normal integration.

## More AI builds

- [Grounded](https://supportbot.abdullahmalik.work): RAG support bot with sources that says "I don't know", with an 80-question eval
- [Nightdesk](https://leads.abdullahmalik.work): AI lead response agent with owner approval
- [Source Check](https://sourcecheck.abdullahmalik.work): AI citation checker: does the page an AI cited actually say that?

## Built by

[Abdullah Malik](https://abdullahmalik.work) · [Fluxwright](https://www.fluxwright.co) · [GitHub](https://github.com/MalikAbdullahhh) · [LinkedIn](https://www.linkedin.com/in/abdullahmalik7/)

## License

MIT
