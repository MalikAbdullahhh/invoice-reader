// Reads all 25 test invoices with both models and saves every reply. No scoring here; see score.mjs.
//   node scripts/eval.mjs [--base http://localhost:8791] [--runs 3] [--set clean|rough] [--only 2]
//   --only K re-reads just run K, keeping the rows that already succeeded (for a run cut short by the daily AI quota)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
const root = new URL('../', import.meta.url)
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const base = arg('base', 'http://localhost:8791'), runs = Number(arg('runs', 3)), set = arg('set', 'clean')
const key = process.env.EVAL_KEY || readFileSync(new URL('.dev.vars', root), 'utf8').match(/EVAL_KEY=(\S+)/)[1]
const truth = JSON.parse(readFileSync(new URL('testset/truth.json', root), 'utf8'))
mkdirSync(new URL('results/runs/', root), { recursive: true })

// a flaky home connection shouldn't end a run: retry network errors (not HTTP errors) for up to ~3 minutes
async function netFetch(url, opts) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(120_000) }) }
    catch (e) { if (i >= 8) throw e; console.error(`  network: ${e.cause?.code ?? e.message}, retrying`); await new Promise((s) => setTimeout(s, 5000 * (i + 1))) }
  }
}

async function readOne(t) {
  const file = set === 'rough' ? `rough/${t.id}.jpg` : t.image
  const f = new URL(`testset/images/${file}`, root)
  const image = `data:image/${file.endsWith('.jpg') ? 'jpeg' : 'png'};base64,` + readFileSync(f).toString('base64')
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await netFetch(`${base}/api/read`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-eval-key': key }, body: JSON.stringify({ image, models: ['scout', 'mistral'] }) })
    const r = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
    if (res.ok) return { id: t.id, scout: r.invoice, mistral: r.second, ms: r.ms, raw: r.raw }
    if (attempt === 3) return { id: t.id, error: r.error ?? `HTTP ${res.status}`, raw: r.raw }
    await new Promise((s) => setTimeout(s, 3000 * attempt))
  }
}

const only = arg('only', null)
for (let k = only ? Number(only) : 1; k <= (only ? Number(only) : runs); k++) {
  const file = new URL(`results/runs/run-${set}-${k}.json`, root)
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).rows : []
  const rows = truth.map((t) => old.find((r) => r && r.id === t.id && !r.error) ?? null)
  const todo = rows.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0)
  let next = 0
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < todo.length) { const i = todo[next++]; rows[i] = await readOne(truth[i]); process.stdout.write(rows[i].error ? 'x' : '.') }
  }))
  writeFileSync(new URL(`results/runs/run-${set}-${k}.json`, root), JSON.stringify({ at: new Date().toISOString(), base, set, rows }, null, 1) + '\n')
  console.log(` run ${k}: ${rows.filter((r) => !r.error).length}/${rows.length} read`)
}
