// Recount · front end. Plain JS. GSAP (optional) drives the scan beam and reveals; the page works without it.
import { decide } from '/checks.js'
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const G = () => (!reduced && window.gsap) || null
const toast = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600) }
const money = (x) => (x == null ? '' : Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

// ------------------------------------------------------------------ theme, nav, reveal
const themeBtn = $('#themeBtn')
const setLabel = () => themeBtn.setAttribute('aria-label', document.documentElement.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')
setLabel()
themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  const apply = () => { document.documentElement.dataset.theme = next; try { localStorage.setItem('rc-theme', next) } catch {} setLabel() }
  if (!document.startViewTransition || reduced) return apply()
  const r = themeBtn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
  const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document.startViewTransition(apply).ready.then(() => document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.6,0,.2,1)', pseudoElement: '::view-transition-new(root)' }))
})
const nav = $('#nav')
addEventListener('scroll', () => nav.classList.toggle('scrolled', scrollY > 8), { passive: true })
const links = $$('.links a')
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${e.target.id}`)) }), { rootMargin: '-45% 0px -50% 0px' })
;['try', 'how', 'results', 'faq'].forEach((id) => io.observe($(`#${id}`)))
$$('.sec-head, .desk, .step, .setups, .grid-wrap, .faq-grid > *, .hire').forEach((el) => el.classList.add('rv'))
const rio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target) } }), { rootMargin: '0px 0px -8% 0px' })
$$('.rv').forEach((el) => rio.observe(el))
setTimeout(() => $('.hero h1 .u')?.classList.add('on'), 200)

// ------------------------------------------------------------------ data
const EV = await fetch('/eval.json').then((r) => r.json()).catch(() => null)
const TRUTH = new Map((EV?.truth ?? []).map((t) => [t.id, t]))
const S = (set, k) => EV?.summary.find((s) => s.set === set && s.k === k)
if (EV) {
  const live = S('all', 'twice')
  $('#sSlip').textContent = live.slipped
  $('#sReads').textContent = live.n
  $('#sCaught').textContent = `${live.plantedCaught}/${live.plantedN}`
  $('#sCaught').nextElementSibling.textContent = 'reads of an invoice with a planted mistake sent to a human'
  $('#sAuto').textContent = `${live.cleanApproved}/${live.cleanN}`
  $('#sAuto').nextElementSibling.textContent = 'reads of a clean invoice approved with no human'
  $('#sMs').textContent = `${(EV.timing.both / 1000).toFixed(1)}s`
  $$('.msHint').forEach((el) => (el.textContent = Math.round(EV.timing.both / 1000)))
}

// ------------------------------------------------------------------ samples
const LABEL = { line_math: 'a line that doesn’t add up', subtotal: 'a wrong subtotal', total: 'a wrong total', tax: 'wrong tax', due_before_issue: 'due before it was issued', missing_number: 'no invoice number' }
let rough = false
function renderSamples() {
  const tiles = [...TRUTH.values()].map((t) => {
    const src = rough ? `/samples/rough/${t.id}.jpg` : `/samples/${t.id}.jpg`
    return `<button type="button" class="smp" role="listitem" data-id="${t.id}" title="${esc(t.vendor)}"><img src="${rough ? `/samples/rough/${t.id}.jpg` : `/samples/thumbs/${t.id}.jpg`}" data-full="${src}" alt="" loading="lazy"><b>${esc(t.vendor)}</b><small class="${t.planted ? 'pl' : ''}">${t.planted ? 'planted mistake' : `${t.currency} · ${t.photo ? 'photo' : t.template}`}</small></button>`
  })
  $('#samples').innerHTML = `<button type="button" class="smp upload" id="upTile"><span><svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/></svg>Your own<br>invoice</span></button>
    <button type="button" class="smp upload" id="roughTile" aria-pressed="${rough}"><span><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/></svg>${rough ? 'Show clean<br>versions' : 'Show rough<br>photos'}</span></button>${tiles.join('')}`
  $('#upTile').addEventListener('click', () => $('#file').click())
  $('#roughTile').addEventListener('click', () => { rough = !rough; renderSamples() })
  $$('.smp[data-id]').forEach((b) => b.addEventListener('click', () => readSample(b)))
}
if (EV) renderSamples()

// ------------------------------------------------------------------ reading
const paper = $('#paper'), drop = $('#drop'), img = $('#paperImg'), beam = $('#beam')
let busy = false, current = null, beamTl = null
function startBeam() {
  const g = G(); beam.style.opacity = 1
  if (!g) return
  beamTl = g.fromTo(beam, { yPercent: -100, top: '0%' }, { top: '100%', duration: 1.6, ease: 'sine.inOut', repeat: -1, yoyo: true })
}
function stopBeam() { beamTl?.kill(); beamTl = null; G() ? G().to(beam, { opacity: 0, duration: 0.3 }) : (beam.style.opacity = 0) }

async function toDataUrl(blob) {
  const bmp = await createImageBitmap(blob)
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.9)
}

async function run(blob, meta, btn = null) {
  if (busy) return
  busy = true
  const url = URL.createObjectURL(blob)
  img.src = url; drop.hidden = true; paper.hidden = false
  setVerdict('busy', 'Reading…', 'Two models are reading the invoice at the same time, then the checks run.')
  $('#tabBody').innerHTML = '<p class="empty">Reading the invoice…</p>'; $('#chkCount').textContent = ''
  startBeam()
  try {
    const data = await toDataUrl(blob)
    const res = await fetch('/api/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: data }) })
    const r = await res.json()
    if (!res.ok) throw new Error(r.error || `Error ${res.status}`)
    current = { r, meta, inv: structuredClone(r.invoice), edited: false, saved: false, btn }
    render()
  } catch (e) {
    setVerdict('err', 'Couldn’t read that one', esc(e.message))
    $('#tabBody').innerHTML = '<p class="empty">Try another invoice, or try again in a minute.</p>'
  } finally { stopBeam(); busy = false }
}
// samples show the saved read from test run 1 straight away (no AI call); "Read it live" sends the image to the models
async function readSample(btn, live = false) {
  if (busy) return
  $$('.smp').forEach((b) => b.classList.toggle('on', b === btn))
  const meta = TRUTH.get(btn.dataset.id)
  const blob = await fetch($('img', btn).dataset.full).then((r) => r.blob())
  const saved = !live && EV?.saved?.find((s) => s.id === meta.id && s.set === (rough ? 'rough' : 'clean'))
  if (!saved) return run(blob, meta, btn)
  img.src = URL.createObjectURL(blob); drop.hidden = true; paper.hidden = false
  current = { r: { invoice: saved.invoice, second: saved.second, ms: saved.ms }, meta, inv: structuredClone(saved.invoice), edited: false, saved: true, btn }
  if (G()) { startBeam(); setTimeout(stopBeam, 700) }
  render()
}
$('#pickBtn').addEventListener('click', () => $('#file').click())
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) { $$('.smp').forEach((b) => b.classList.remove('on')); run(f, null) } e.target.value = '' })
;['dragenter', 'dragover'].forEach((t) => $('#scan').addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over') }))
;['dragleave', 'drop'].forEach((t) => $('#scan').addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over') }))
$('#scan').addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f && /^image\//.test(f.type)) run(f, null) })

function setVerdict(cls, title, sub) {
  $('#verdict').className = `verdict ${cls}`
  $('#vTitle').textContent = title
  $('#vSub').innerHTML = sub
}

// ------------------------------------------------------------------ result
const FIELDS = [['vendor', 'Vendor'], ['invoice_number', 'Invoice no.'], ['issue_date', 'Issue date'], ['due_date', 'Due date'], ['currency', 'Currency'], ['subtotal', 'Subtotal'], ['discount', 'Discount'], ['tax_rate', 'Tax rate %'], ['tax', 'Tax'], ['shipping', 'Delivery'], ['total', 'Total']]
const NUMERIC = new Set(['subtotal', 'discount', 'tax_rate', 'tax', 'shipping', 'total'])
const CONF = { checked: 'checked by maths', agreed: 'both reads agree', unsure: 'check this', absent: 'not printed' }
let tab = 'fields'

function render() {
  const { r, meta, inv } = current
  const v = decide(inv, current.edited ? null : r.second) // once you edit, comparing with the second read no longer means anything
  current.v = v
  const failed = v.checks.filter((c) => c.pass !== true).length + (v.disagree.length ? 1 : 0)
  const planted = meta?.planted ? ` This sample has a planted mistake: <b>${LABEL[meta.planted.kind]}</b>.` : meta ? ' This sample is a clean one.' : ''
  const secs = `${(r.ms.total / 1000).toFixed(1)}s`
  const src = current.saved ? ` Saved read from the test run. <button type="button" class="relive" id="relive">Read it live</button>` : ''
  if (v.approve) setVerdict('ok', current.edited ? 'Approved, after your edits' : 'Approved', `All ${v.checks.length} checks pass${current.edited ? "" : " and both reads agree"}. ${secs}.${planted}${src}`)
  else setVerdict('hum', current.edited ? 'Needs a human, after your edits' : 'Needs a human', `${esc(v.reasons[0])}${v.reasons.length > 1 ? ` (+${v.reasons.length - 1} more)` : ''}. ${secs}.${planted}${src}`)
  $('#relive')?.addEventListener('click', () => readSample(current.btn, true))
  $('#chkCount').textContent = `${v.checks.length - v.checks.filter((c) => c.pass !== true).length}/${v.checks.length}${v.disagree.length ? ' · ≠' : ''}`
  paintTab()
}

function paintTab() {
  const { inv, v, r } = current
  const body = $('#tabBody')
  if (tab === 'fields') {
    const badLines = new Set(v.checks.flatMap((c) => (c.pass === false ? c.fields : [])).filter((f) => f.startsWith('lines.')).map((f) => +f.split('.')[1]))
    const badFields = new Set(v.checks.flatMap((c) => (c.pass === false ? c.fields : [])))
    body.innerHTML = `<div class="kv">${FIELDS.map(([k, l]) => {
      const c = k === 'tax_rate' ? null : v.confidence[k]
      return `<span class="k">${l}</span><input data-k="${k}" value="${esc(NUMERIC.has(k) && inv[k] != null ? inv[k] : inv[k] ?? '')}" ${NUMERIC.has(k) ? 'inputmode="decimal"' : ''} class="${badFields.has(k) ? 'bad' : ''}" aria-label="${l}"><span class="chip ${c ?? 'absent'}">${c ? CONF[c] : ''}</span>`
    }).join('')}</div>
    <table class="lines-t"><tr><th>Line</th><th>Qty</th><th>Price</th><th>Amount</th></tr>${(inv.lines ?? []).map((l, i) => `<tr class="${badLines.has(i) ? 'bad' : ''}"><td title="${esc(l.description)}">${esc(l.description)}</td>${['qty', 'unit_price', 'amount'].map((f) => `<td><input data-l="${i}" data-f="${f}" value="${l[f] ?? ''}" inputmode="decimal" aria-label="Line ${i + 1} ${f}"></td>`).join('')}</tr>`).join('')}</table>
    <p class="edited"><span>Change any number and the checks re-run in your browser.</span>${current.edited ? '<button type="button" id="resetEd">Undo my edits</button>' : ''}</p>`
    $$('.kv input').forEach((el) => el.addEventListener('change', () => { const k = el.dataset.k; inv[k] = NUMERIC.has(k) ? (el.value.trim() === '' ? null : Number(el.value.replace(/,/g, ''))) : el.value.trim() || null; current.edited = true; render() }))
    $$('.lines-t input').forEach((el) => el.addEventListener('change', () => { inv.lines[+el.dataset.l][el.dataset.f] = el.value.trim() === '' ? null : Number(el.value.replace(/,/g, '')); current.edited = true; render() }))
    $('#resetEd')?.addEventListener('click', () => { current.inv = structuredClone(current.r.invoice); current.edited = false; render() })
  } else if (tab === 'checks') {
    body.innerHTML = `<ul class="ck">${v.checks.map((c) => `<li><i class="${c.pass === true ? 'p' : c.pass === false ? 'f' : 'x'}">${c.pass === true ? '✓' : c.pass === false ? '✕' : '?'}</i><div><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></div></li>`).join('')}
      ${r.second ? `<li class="${v.disagree.length ? 'dis' : ''}"><i class="${v.disagree.length ? 'x' : 'p'}">${v.disagree.length ? '≠' : '✓'}</i><div><b>Second read agrees</b><small>${v.disagree.length ? `Mistral read these differently: ${esc(v.disagree.join(', ').replace(/_/g, ' '))}${v.disagree.filter((f) => f !== 'lines').map((f) => ` · ${f.replace(/_/g, ' ')}: ${esc(fmtVal(inv[f]))} vs ${esc(fmtVal(r.second[f]))}`).join('')}` : 'Mistral Small 3.1 read the same vendor, number, dates and amounts'}</small></div></li>` : ''}</ul>`
  } else {
    body.innerHTML = `<button type="button" class="copy" id="copyJson">Copy</button><pre class="json">${esc(JSON.stringify({ ...inv, approved: v.approve, reasons: v.reasons }, null, 2))}</pre>`
    $('#copyJson').addEventListener('click', async () => { try { await navigator.clipboard.writeText(JSON.stringify({ ...inv, approved: v.approve, reasons: v.reasons }, null, 2)); toast('JSON copied') } catch { toast('Couldn’t copy') } })
  }
}
const fmtVal = (x) => (typeof x === 'number' ? money(x) : x ?? 'nothing')
$$('#tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.t; $$('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b))); if (current?.v) paintTab() }))

// ------------------------------------------------------------------ results
const SETNAME = { clean: 'Clean images', rough: 'Rough phone photos', all: 'Both' }
let set = 'rough'
function renderSetups() {
  const rows = ['read', 'checks', 'twice'].map((k) => S(set, k))
  const live = S(set, 'twice'), checks = S(set, 'checks')
  $('#setups').innerHTML = `<div class="set-tabs" role="tablist">${['clean', 'rough', 'all'].map((s) => `<button role="tab" data-s="${s}" aria-selected="${s === set}">${SETNAME[s]}</button>`).join('')}</div>
    <div class="su h"><span style="text-align:left">Setup · ${rows[0].n} reads</span><span>Wrong data approved</span><span>Mistakes caught</span><span>Clean approved</span></div>
    ${rows.map((s) => `<div class="su ${s.k === 'twice' ? 'live' : ''}"><div><b>${esc(s.label)}</b><small>${esc(s.note)}</small></div><div class="num ${s.slipped ? 'bad' : 'ok'}">${s.slipped}</div><div class="num">${s.plantedCaught}<small>/${s.plantedN}</small></div><div class="num">${s.cleanApproved}<small>/${s.cleanN}</small></div></div>`).join('')}
    <p class="res-take">${take(set, checks, live)}</p>`
  $$('.set-tabs button').forEach((b) => b.addEventListener('click', () => { set = b.dataset.s; renderSetups() }))
}
function take(set, checks, live) {
  const caughtByTwice = checks.slipped - live.slipped
  const misreadClean = live.cleanFlaggedRight
  const parts = []
  parts.push(`Checks alone let <b>${checks.slipped}</b> wrong read${checks.slipped === 1 ? '' : 's'} through`)
  parts.push(caughtByTwice > 0 ? `the second read caught ${caughtByTwice} of ${caughtByTwice === 1 ? 'it' : 'them'}` : 'the second read added nothing here')
  const tail = live.falseAlarm ? ` The cost: ${live.falseAlarm} correct read${live.falseAlarm === 1 ? '' : 's'} sent to a human because the two models disagreed.` : ''
  return `${parts.join(', and ')}.${misreadClean ? ` ${misreadClean} clean invoice read${misreadClean === 1 ? ' was' : 's were'} misread and correctly sent to a human.` : ''}${tail}`
}
function renderGrid() {
  const ids = [...TRUTH.keys()]
  const rowsDef = (EV.sets.includes('rough') ? ['clean', 'rough'] : ['clean']).flatMap((s) => [1, 2, 3].map((k) => [s, k]))
  const grid = $('#igrid')
  grid.style.gridTemplateColumns = `66px repeat(${ids.length}, minmax(0, 1fr))`
  let h = '<span></span>' + ids.map((id, i) => `<span class="ch">${(i + 1) % 5 === 0 || i === 0 ? i + 1 : ''}</span>`).join('')
  for (const [s, k] of rowsDef) {
    h += `<span class="rl">${s} · ${k}</span>`
    for (const id of ids) {
      const d = EV.detail.find((x) => x.id === id && x.set === s && x.run === k)
      if (!d) { h += '<span></span>'; continue }
      const p = d.pipes.twice
      const bad = p.approve && (d.planted || d.wrong.scout.length)
      h += `<button type="button" class="${bad ? 'bad' : p.approve ? '' : 'hum'} ${d.planted ? 'pl' : ''}" data-id="${id}" data-s="${s}" data-k="${k}" aria-label="${id} ${s} run ${k}"></button>`
    }
  }
  grid.innerHTML = h
  $$('#igrid button').forEach((b) => { const f = () => note(b); b.addEventListener('mouseenter', f); b.addEventListener('click', f); b.addEventListener('focus', f) })
}
function note(b) {
  $$('#igrid button').forEach((x) => x.classList.toggle('sel', x === b))
  const d = EV.detail.find((x) => x.id === b.dataset.id && x.set === b.dataset.s && x.run === +b.dataset.k), t = TRUTH.get(d.id), p = d.pipes.twice
  const what = t.planted ? `Planted mistake: ${LABEL[t.planted.kind]}.` : 'Clean invoice.'
  const misread = d.wrong.scout.length ? ` Scout misread: ${d.wrong.scout.join(', ').replace(/_/g, ' ')}.` : ' Scout read every field right.'
  $('#gnote').innerHTML = `<b>${esc(t.vendor)}</b> (${d.id}, ${d.set === 'rough' ? 'rough photo' : 'clean image'}, run ${d.run}). ${what}${misread} <b>${p.approve ? 'Approved.' : 'Sent to a human:'}</b> ${p.approve ? '' : esc(p.reasons[0] ?? '')}`
}
if (EV) { renderSetups(); renderGrid() }
