// The checks. Plain JS with no dependencies, shared by the Worker (to decide) and the page (to re-run when you edit a field).
// The model only reads. Everything that decides "approve" or "send to a human" is in this file.

const TOL = 0.011 // money is compared to the cent, with a hair of float slack
const round2 = (x) => Math.round(x * 100) / 100
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const fmt = (x) => (x == null ? '—' : round2(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))

/**
 * @param {object} inv  the extracted invoice (see FIELDS in the Worker prompt)
 * @returns {{ok: boolean, checks: {id: string, label: string, pass: boolean|null, detail: string, fields: string[]}[]}}
 *   pass === null means "couldn't run" (a value it needs is missing), which also sends the invoice to a human.
 */
export function runChecks(inv) {
  const checks = []
  const add = (id, label, pass, detail, fields) => checks.push({ id, label, pass, detail, fields })
  const lines = Array.isArray(inv.lines) ? inv.lines : []

  // 1. required fields
  const missing = ['vendor', 'invoice_number', 'issue_date', 'currency', 'total'].filter((k) => inv[k] == null || inv[k] === '')
  add('required', 'Required fields are there', missing.length === 0, missing.length ? `Missing: ${missing.join(', ').replace(/_/g, ' ')}` : 'Vendor, invoice number, date, currency and total all found', missing)

  // 2. every line: qty × unit price = amount
  if (!lines.length) add('lines', 'Each line adds up', null, 'No line items found', ['lines'])
  else {
    const bad = []
    lines.forEach((l, i) => {
      const q = num(l.qty), p = num(l.unit_price), a = num(l.amount)
      if (q == null || p == null || a == null) bad.push({ i, msg: `line ${i + 1} is missing a number` })
      else if (Math.abs(q * p - a) > TOL) bad.push({ i, msg: `line ${i + 1}: ${q} × ${fmt(p)} = ${fmt(q * p)}, printed ${fmt(a)}` })
    })
    add('lines', 'Each line adds up', bad.length === 0, bad.length ? bad.map((b) => b.msg).join('; ') : `${lines.length} line${lines.length > 1 ? 's' : ''}: quantity × price = amount`, bad.map((b) => `lines.${b.i}`))
  }

  // 3. lines add up to the subtotal (or, with no subtotal printed, to the total minus tax and extras)
  const sumLines = lines.length && lines.every((l) => num(l.amount) != null) ? round2(lines.reduce((s, l) => s + l.amount, 0)) : null
  const disc = num(inv.discount) ?? 0, tax = num(inv.tax) ?? 0, ship = num(inv.shipping) ?? 0
  const sub = num(inv.subtotal), total = num(inv.total)
  if (sumLines == null) add('sum', 'Lines add up to the subtotal', null, 'Line amounts missing', ['subtotal'])
  else if (sub != null) add('sum', 'Lines add up to the subtotal', Math.abs(sumLines - sub) <= TOL * 2, `Lines add up to ${fmt(sumLines)}, subtotal says ${fmt(sub)}`, ['subtotal'])
  else if (total != null) add('sum', 'Lines add up to the total', Math.abs(sumLines - disc + tax + ship - total) <= TOL * 2, `No subtotal printed. Lines ${fmt(sumLines)}${disc ? ` − discount ${fmt(disc)}` : ''}${tax ? ` + tax ${fmt(tax)}` : ''}${ship ? ` + delivery ${fmt(ship)}` : ''} = ${fmt(sumLines - disc + tax + ship)}, total says ${fmt(total)}`, ['total'])
  else add('sum', 'Lines add up to the subtotal', null, 'No subtotal or total found', ['subtotal', 'total'])

  // 4. subtotal − discount + tax + shipping = total
  if (sub != null && total != null) {
    const calc = round2(sub - disc + tax + ship)
    add('total', 'Total = subtotal − discount + tax + delivery', Math.abs(calc - total) <= TOL * 2, `${fmt(sub)}${disc ? ` − ${fmt(disc)}` : ''}${tax ? ` + ${fmt(tax)}` : ''}${ship ? ` + ${fmt(ship)}` : ''} = ${fmt(calc)}, total says ${fmt(total)}`, ['total'])
  }

  // 5. tax matches the printed rate
  const rate = num(inv.tax_rate)
  if (rate != null && rate > 0 && sub != null) {
    const want = round2(((sub - disc) * rate) / 100)
    add('tax', `Tax is ${rate}% of the taxable amount`, Math.abs(want - tax) <= 0.02 + Math.abs(want) * 0.0005, `${rate}% of ${fmt(sub - disc)} = ${fmt(want)}, tax says ${fmt(tax)}`, ['tax'])
  }

  // 6. dates make sense
  if (!isDate(inv.issue_date)) add('dates', 'Dates make sense', null, inv.issue_date ? `Issue date "${inv.issue_date}" isn't a valid date` : 'No issue date', ['issue_date'])
  else if (inv.due_date != null && !isDate(inv.due_date)) add('dates', 'Dates make sense', null, `Due date "${inv.due_date}" isn't a valid date`, ['due_date'])
  else if (inv.due_date && inv.due_date < inv.issue_date) add('dates', 'Dates make sense', false, `Due ${inv.due_date} is before the issue date ${inv.issue_date}`, ['due_date'])
  else add('dates', 'Dates make sense', true, inv.due_date ? `Issued ${inv.issue_date}, due ${inv.due_date}` : `Issued ${inv.issue_date}, no due date`, [])

  return { ok: checks.every((c) => c.pass === true), checks }
}

/** fields that two independent reads should agree on, and how to compare them */
export const KEY_FIELDS = ['vendor', 'invoice_number', 'issue_date', 'due_date', 'currency', 'subtotal', 'discount', 'tax', 'shipping', 'total']

const normText = (s) => (s == null ? null : String(s).toLowerCase().replace(/[^a-z0-9]/g, ''))
export function same(field, a, b) {
  if (field === 'vendor') { const x = normText(a), y = normText(b); return x === y || (!!x && !!y && (x.includes(y) || y.includes(x))) }
  if (field === 'invoice_number') return normText(a) === normText(b)
  if (['subtotal', 'discount', 'tax', 'shipping', 'total'].includes(field)) return Math.abs((num(a) ?? 0) - (num(b) ?? 0)) <= TOL
  return (a ?? null) === (b ?? null)
}

/** compares two reads field by field. Lines are compared by count and amounts. */
export function compareReads(a, b) {
  const diff = KEY_FIELDS.filter((f) => !same(f, a[f], b[f]))
  const la = (a.lines ?? []).map((l) => num(l.amount)), lb = (b.lines ?? []).map((l) => num(l.amount))
  const linesSame = la.length === lb.length && la.every((x, i) => Math.abs((x ?? 0) - (lb[i] ?? 0)) <= TOL)
  if (!linesSame) diff.push('lines')
  return diff
}

/**
 * The decision. Approve only when every check passes and (if there was a second read) the two reads agree.
 * Confidence per field: "checked" = an arithmetic check covers it and passed; "agreed" = both reads match; "unsure" otherwise.
 */
export function decide(inv, second = null) {
  const { ok, checks } = runChecks(inv)
  const disagree = second ? compareReads(inv, second) : []
  const reasons = checks.filter((c) => c.pass !== true).map((c) => c.detail)
  if (disagree.length) reasons.push(`Two reads disagree on: ${disagree.join(', ').replace(/_/g, ' ')}`)
  const covered = new Set()
  const pass = (id) => checks.find((c) => c.id === id)?.pass === true
  if (pass('lines')) covered.add('lines')
  if (pass('sum')) { covered.add('subtotal'); covered.add('lines') }
  if (pass('total')) ['subtotal', 'discount', 'tax', 'shipping', 'total'].forEach((f) => covered.add(f))
  if (pass('sum') && inv.subtotal == null) covered.add('total')
  if (pass('tax')) covered.add('tax')
  const conf = {}
  for (const f of [...KEY_FIELDS, 'lines']) {
    if (inv[f] == null && f !== 'lines') { conf[f] = 'absent'; continue }
    conf[f] = disagree.includes(f) ? 'unsure' : covered.has(f) ? 'checked' : second ? 'agreed' : 'unsure'
  }
  return { approve: ok && disagree.length === 0, reasons, checks, disagree, confidence: conf }
}
