// Scores the saved reads against testset/truth.json. No model calls, so the rules can change and everything re-scores.
// Writes results/SUMMARY.md and public/eval.json.
//   node scripts/score.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { decide } from '../public/checks.js'
const root = new URL('../', import.meta.url)
const truth = JSON.parse(readFileSync(new URL('testset/truth.json', root), 'utf8'))
const T = new Map(truth.map((t) => [t.id, t]))
const runs = readdirSync(new URL('results/runs/', root)).filter((f) => /^run-(clean|rough)-\d+\.json$/.test(f)).sort().map((f) => ({ ...JSON.parse(readFileSync(new URL(`results/runs/${f}`, root), 'utf8')), k: Number(f.match(/(\d+)\.json$/)[1]) }))
const SETS = ['clean', 'rough', 'all']

const TOL = 0.011
const norm = (s) => (s == null ? null : String(s).toLowerCase().replace(/[^a-z0-9]/g, '')) || null
const n0 = (x) => (typeof x === 'number' ? x : 0)
// what counts as "read right" for each field
const FIELDS = {
  vendor: (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.includes(y) || y.includes(x)) },
  invoice_number: (a, b) => norm(a) === norm(b),
  issue_date: (a, b) => (a ?? null) === (b ?? null),
  due_date: (a, b) => (a ?? null) === (b ?? null),
  currency: (a, b) => (a ?? null) === (b ?? null),
  subtotal: (a, b) => (b == null ? a == null : a != null && Math.abs(a - b) <= TOL),
  discount: (a, b) => Math.abs(n0(a) - n0(b)) <= TOL,
  tax: (a, b) => Math.abs(n0(a) - n0(b)) <= TOL,
  shipping: (a, b) => Math.abs(n0(a) - n0(b)) <= TOL,
  total: (a, b) => a != null && b != null && Math.abs(a - b) <= TOL,
  lines: (a, b) => Array.isArray(a) && a.length === b.length && a.every((l, i) => ['qty', 'unit_price', 'amount'].every((k) => l[k] != null && Math.abs(l[k] - b[i][k]) <= TOL))
}
const wrongFields = (read, t) => (read ? Object.keys(FIELDS).filter((f) => !FIELDS[f](read[f], t[f])) : ['unreadable'])

const PIPES = [
  { k: 'read', label: 'Read only', note: 'Llama 4 Scout reads; everything is accepted', run: (r) => ({ approve: !!r.scout, reasons: [] }) },
  { k: 'checks', label: 'Read + checks', note: 'Scout reads; plain code checks the maths, dates and required fields', run: (r) => (r.scout ? decide(r.scout) : { approve: false, reasons: ['unreadable'] }) },
  { k: 'twice', label: 'Read twice + checks', note: 'Scout and Mistral Small 3.1 read separately; checks pass and both reads agree', run: (r) => (r.scout && r.mistral ? decide(r.scout, r.mistral) : { approve: false, reasons: ['unreadable'] }) }
]

const detail = [], saved = [], skipped = []
const blank = () => ({ approved: 0, slipped: [], plantedCaught: 0, plantedN: 0, cleanApproved: 0, cleanN: 0, cleanFlaggedRight: 0, falseAlarm: 0, n: 0 })
const tally = Object.fromEntries(SETS.map((s) => [s, Object.fromEntries(PIPES.map((p) => [p.k, blank()]))]))
const fieldAcc = Object.fromEntries(SETS.map((s) => [s, { scout: {}, mistral: {} }]))
for (const s of SETS) for (const m of ['scout', 'mistral']) for (const f of Object.keys(FIELDS)) fieldAcc[s][m][f] = [0, 0]

runs.forEach((run) => {
  const ri = run.k - 1
  for (const r of run.rows) {
    if (!r || r.error) { skipped.push(`${run.set}-${run.k}:${r?.id}`); continue } // the API failed (quota, timeout): not a read, so not scored
    const t = T.get(r.id)
    const wrongS = wrongFields(r.scout, t), wrongM = wrongFields(r.mistral, t)
    for (const set of [run.set, 'all']) for (const [m, w, read] of [['scout', wrongS, r.scout], ['mistral', wrongM, r.mistral]]) if (read) for (const f of Object.keys(FIELDS)) { fieldAcc[set][m][f][1]++; if (!w.includes(f)) fieldAcc[set][m][f][0]++ }
    const row = { id: r.id, set: run.set, run: ri + 1, planted: t.planted?.kind ?? null, photo: t.photo, template: t.template, wrong: { scout: wrongS, mistral: wrongM }, pipes: {} }
    if (ri === 0) saved.push({ id: r.id, set: run.set, invoice: r.scout, second: r.mistral, ms: r.ms })
    for (const p of PIPES) for (const set of [run.set, 'all']) {
      const v = p.run(r), s = tally[set][p.k]
      s.n++
      if (set !== 'all') row.pipes[p.k] = { approve: v.approve, reasons: v.reasons }
      if (v.approve) s.approved++
      // a wrong value that reached the books: approved, and the primary read has a wrong field, or the invoice itself had a planted mistake
      if (v.approve && (wrongS.length || t.planted)) s.slipped.push({ id: r.id, set: run.set, run: ri + 1, fields: wrongS, planted: t.planted?.kind ?? null })
      if (t.planted) { s.plantedN++; if (!v.approve) s.plantedCaught++ }
      else {
        s.cleanN++
        if (v.approve) s.cleanApproved++
        else if (wrongS.length) s.cleanFlaggedRight++ // the read was wrong, and it got caught
        else s.falseAlarm++ // read was right, sent to a human anyway
      }
    }
    detail.push(row)
  }
})

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0)
const summary = SETS.flatMap((set) => PIPES.map((p) => {
  const s = tally[set][p.k]
  return { set, k: p.k, label: p.label, note: p.note, n: s.n, approved: s.approved, slipped: s.slipped.length, slippedList: s.slipped, plantedCaught: s.plantedCaught, plantedN: s.plantedN, cleanApproved: s.cleanApproved, cleanN: s.cleanN, cleanFlaggedRight: s.cleanFlaggedRight, falseAlarm: s.falseAlarm }
}))
const acc = Object.fromEntries(SETS.map((set) => [set, Object.fromEntries(Object.entries(fieldAcc[set]).map(([m, o]) => [m, Object.fromEntries(Object.entries(o).map(([f, [a, b]]) => [f, { right: a, n: b, pct: pct(a, b) }]))]))]))
const docAcc = Object.fromEntries(SETS.map((set) => { const ds = detail.filter((d) => set === 'all' || d.set === set); return [set, Object.fromEntries(['scout', 'mistral'].map((m) => [m, { allRight: ds.filter((d) => d.wrong[m].length === 0).length, n: ds.length }]))] }))
const ms = runs.flatMap((r) => r.rows.map((x) => x.ms).filter(Boolean))
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] }
const timing = { scout: median(ms.map((m) => m.first)), mistral: median(ms.map((m) => m.second)), both: median(ms.map((m) => m.total)) }

const out = { at: new Date().toISOString(), runs: Math.max(...runs.map((r) => r.k)), sets: [...new Set(runs.map((r) => r.set))], invoices: truth.length, planted: truth.filter((t) => t.planted).length, photos: truth.filter((t) => t.photo).length, summary, fieldAcc: acc, docAcc, timing, detail, saved, skipped, truth: truth.map(({ id, vendor, template, currency, photo, planted, image, total }) => ({ id, vendor, template, currency, photo, planted, image, total })) }
writeFileSync(new URL('public/eval.json', root), JSON.stringify(out) + '\n')

const L = []
L.push(`# Results\n\nGenerated by \`scripts/score.mjs\` from ${out.runs} runs over ${truth.length} synthetic invoices (${out.planted} with one planted mistake, ${out.photos} photographed at an angle), each as a clean image and as a rough phone photo.\n`)
const SETNAME = { clean: 'Clean images', rough: 'Rough phone photos', all: 'Both' }
L.push('| Images | Setup | Auto-approved | Wrong data approved | Planted mistakes caught | Clean invoices auto-approved | Clean, sent to a human because the read was wrong | Clean, read right, sent to a human anyway |\n|---|---|---|---|---|---|---|---|')
for (const s of summary) L.push(`| ${SETNAME[s.set]} | ${s.label} | ${s.approved}/${s.n} | **${s.slipped}** | ${s.plantedCaught}/${s.plantedN} | ${s.cleanApproved}/${s.cleanN} | ${s.cleanFlaggedRight} | ${s.falseAlarm} |`)
L.push(`\n"Wrong data approved" = approved while the invoice had a planted mistake or the read got any field wrong.\n\n## Field accuracy\n\n| Field | Scout, clean | Scout, rough | Mistral, clean | Mistral, rough |\n|---|---|---|---|---|`)
for (const f of Object.keys(FIELDS)) L.push(`| ${f.replace(/_/g, ' ')} | ${acc.clean.scout[f].pct}% | ${acc.rough.scout[f].pct}% | ${acc.clean.mistral[f].pct}% | ${acc.rough.mistral[f].pct}% |`)
L.push(`| **every field right** | ${pct(docAcc.clean.scout.allRight, docAcc.clean.scout.n)}% | ${pct(docAcc.rough.scout.allRight, docAcc.rough.scout.n)}% | ${pct(docAcc.clean.mistral.allRight, docAcc.clean.mistral.n)}% | ${pct(docAcc.rough.mistral.allRight, docAcc.rough.mistral.n)}% |`)
L.push(`\nMedian time: Scout ${timing.scout} ms, Mistral ${timing.mistral} ms, both in parallel ${timing.both} ms.\n\n## What slipped through\n`)
for (const s of summary.filter((x) => x.set !== 'all')) L.push(`- **${SETNAME[s.set]}, ${s.label}:** ${s.slippedList.length ? s.slippedList.map((x) => `${x.id} (run ${x.run}: ${x.planted ? `planted ${x.planted}` : ''}${x.planted && x.fields.length ? '; ' : ''}${x.fields.length ? `misread ${x.fields.join(', ')}` : ''})`).join(', ') : 'nothing'}`)
if (skipped.length) L.push(`\n${skipped.length} request(s) failed at the API and are not scored: ${skipped.join(', ')}`)
writeFileSync(new URL('results/SUMMARY.md', root), L.join('\n') + '\n')
console.log(L.join('\n'))
