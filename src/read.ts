// Reading: one vision model turns an invoice image into JSON. It never decides anything; public/checks.js does.

export const MODELS = {
  scout: '@cf/meta/llama-4-scout-17b-16e-instruct',
  mistral: '@cf/mistralai/mistral-small-3.1-24b-instruct',
  gemma: '@cf/google/gemma-4-26b-a4b-it'
} as const
export type ModelKey = keyof typeof MODELS

export const PROMPT = `You read invoices and receipts. Look at the image and return ONLY a JSON object with these keys:

{
  "vendor": string | null,            // the business that issued it
  "invoice_number": string | null,    // invoice, bill or receipt number exactly as printed, null if none is printed
  "issue_date": "YYYY-MM-DD" | null,
  "due_date": "YYYY-MM-DD" | null,
  "currency": string | null,          // ISO code: PKR, USD, EUR, GBP, AED, SAR...
  "lines": [ { "description": string, "qty": number, "unit_price": number, "amount": number } ],
  "subtotal": number | null,
  "discount": number | null,          // as a positive number
  "tax_rate": number | null,          // percent, e.g. 18 for 18%
  "tax": number | null,
  "shipping": number | null,          // delivery or shipping charge
  "total": number | null
}

Rules:
- Copy every number exactly as printed, even if the arithmetic looks wrong. Never correct or recalculate anything.
- Use null for anything that isn't printed. Don't guess.
- Numbers are plain JSON numbers: no currency symbols, no thousands separators. "1.234,56" means 1234.56.
- Numeric dates written like 03/12/2026 or 03.12.2026 are day first (3 December 2026).
- No explanation, no markdown. Just the JSON object.`

export interface Read { inv: Record<string, any> | null; raw: string; ms: number; model: ModelKey; error?: string }

/** pulls the first {...} block out of a reply, in case the model wraps it in prose or a code fence */
export function parseJson(text: string): Record<string, any> | null {
  const s = text.indexOf('{'), e = text.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try { return JSON.parse(text.slice(s, e + 1)) } catch { return null }
}

const toNum = (x: any): number | null => {
  if (typeof x === 'number' && Number.isFinite(x)) return x
  if (typeof x !== 'string') return null
  let s = x.replace(/[^\d.,-]/g, '')
  if (/,\d{2}$/.test(s) && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.') // 1.234,56
  else s = s.replace(/,/g, '')
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : null
}

/** light clean-up only: types, not values. A wrong number stays wrong so the checks can see it. */
export function normalise(o: Record<string, any> | null) {
  if (!o) return null
  const str = (x: any) => (x == null || x === '' || x === 'null' ? null : String(x).trim())
  const lines = Array.isArray(o.lines) ? o.lines.map((l: any) => ({ description: str(l?.description) ?? '', qty: toNum(l?.qty), unit_price: toNum(l?.unit_price), amount: toNum(l?.amount) })) : []
  return {
    vendor: str(o.vendor), invoice_number: str(o.invoice_number), issue_date: str(o.issue_date), due_date: str(o.due_date),
    currency: str(o.currency)?.toUpperCase() ?? null, lines,
    subtotal: toNum(o.subtotal), discount: o.discount == null ? null : Math.abs(toNum(o.discount) ?? 0) || null, tax_rate: toNum(o.tax_rate), tax: toNum(o.tax), shipping: toNum(o.shipping) || null, total: toNum(o.total)
  }
}

export async function readInvoice(ai: Ai, model: ModelKey, dataUrl: string): Promise<Read> {
  const t0 = Date.now()
  try {
    const out = (await ai.run(MODELS[model] as any, {
      messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: dataUrl } }] }],
      max_tokens: 1800,
      temperature: 0
    } as any)) as unknown as { response?: unknown; choices?: { message?: { content?: string } }[] }
    const r = out.response ?? out.choices?.[0]?.message?.content ?? ''
    const raw = typeof r === 'string' ? r : JSON.stringify(r)
    return { inv: normalise(typeof r === 'object' && r ? (r as any) : parseJson(raw)), raw, ms: Date.now() - t0, model }
  } catch (e: any) {
    return { inv: null, raw: '', ms: Date.now() - t0, model, error: String(e?.message ?? e).slice(0, 300) }
  }
}
