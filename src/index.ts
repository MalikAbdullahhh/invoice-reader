import { readInvoice, MODELS, type ModelKey } from './read'
// @ts-ignore plain JS module shared with the page
import { decide } from '../public/checks.js'

export interface Env {
  AI: Ai
  DB: D1Database
  ASSETS: Fetcher
  RL: RateLimit
  DAILY_CAP: string
  EVAL_KEY?: string
}

// what runs on the page: Llama 4 Scout reads, Mistral Small reads again, checks.js decides
const PRIMARY: ModelKey = 'scout'
const SECOND: ModelKey = 'mistral'
const MAX_BYTES = 2_500_000

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/health') return json({ ok: true, models: { primary: MODELS[PRIMARY], second: MODELS[SECOND] } })
    if (url.pathname !== '/api/read') return env.ASSETS.fetch(req)
    if (req.method !== 'POST') return json({ error: 'POST an image' }, 405)

    const isEval = !!env.EVAL_KEY && req.headers.get('x-eval-key') === env.EVAL_KEY
    if (!isEval) {
      const ip = req.headers.get('cf-connecting-ip') ?? 'anon'
      const { success } = await env.RL.limit({ key: ip })
      if (!success) return json({ error: 'Too many invoices in a minute. Wait a moment and try again.' }, 429)
      const day = new Date().toISOString().slice(0, 10)
      const row = await env.DB.prepare('INSERT INTO daily (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n').bind(day).first<{ n: number }>()
      if ((row?.n ?? 0) > Number(env.DAILY_CAP)) return json({ error: "Today's free reads are used up. Try again tomorrow, or run it yourself from the GitHub repo." }, 429)
    }

    let body: { image?: string; models?: string[]; second?: boolean }
    try { body = await req.json() } catch { return json({ error: 'Send JSON: { image: "data:image/jpeg;base64,..." }' }, 400) }
    const image = body.image ?? ''
    if (!/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return json({ error: 'The image must be a PNG, JPEG or WebP data URL.' }, 400)
    if (image.length > MAX_BYTES * 1.37) return json({ error: 'Image too large. Keep it under 2.5 MB.' }, 413)

    // the eval may pick which models read; the page always gets the live setup
    const pick = (k: unknown): ModelKey | null => (typeof k === 'string' && k in MODELS ? (k as ModelKey) : null)
    const first = (isEval && pick(body.models?.[0])) || PRIMARY
    const second = body.second === false ? null : (isEval && pick(body.models?.[1])) || SECOND

    const t0 = Date.now()
    const [a, b] = await Promise.all([readInvoice(env.AI, first, image), second ? readInvoice(env.AI, second, image) : Promise.resolve(null)])
    if (!a.inv) {
      if (/4006|neurons/i.test(a.error ?? '')) return json({ error: "Today's free AI allowance is used up. The samples still show their saved test reads; try your own invoice tomorrow." }, 503)
      return json({ error: a.error ? 'The reader failed. Try again in a minute.' : "Couldn't read an invoice in that image.", raw: isEval ? a.raw : undefined, detail: isEval ? a.error : undefined }, isEval && a.error ? 503 : 422)
    }
    const verdict = decide(a.inv, b?.inv ?? null)
    // the live setup needs two reads to agree: if the second one failed, there's nothing to agree with
    if (second && !b?.inv) { verdict.approve = false; verdict.reasons.push('The second read failed, so there was nothing to compare against') }
    const ms = Date.now() - t0

    // log the outcome only: no image, no extracted text
    if (!isEval) await env.DB.prepare('INSERT INTO reads (ts, approve, failed, ms) VALUES (?, ?, ?, ?)').bind(Date.now(), verdict.approve ? 1 : 0, verdict.checks.filter((c: any) => c.pass !== true).map((c: any) => c.id).join(',') + (verdict.disagree.length ? ',disagree' : ''), ms).run()

    return json({
      invoice: a.inv,
      second: b?.inv ?? null,
      ...verdict,
      models: { first: MODELS[first], second: second ? MODELS[second] : null },
      ms: { first: a.ms, second: b?.ms ?? null, total: ms },
      raw: isEval ? { first: a.raw, second: b?.raw ?? null } : undefined
    })
  }
} satisfies ExportedHandler<Env>
