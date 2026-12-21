import { timingSafeEqual } from 'node:crypto'
import { NextRequest } from 'next/server'

export function cleanEmail(raw: unknown): string {
  const text = String(raw || '').trim()
  const match = text.match(/<([^<>@\s]+@[^<>@\s]+)>/)
  const picked = (match ? match[1] : text).trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(picked) ? picked : ''
}

export function extractDomain(email: string): string {
  const at = email.indexOf('@')
  return at > 0 ? email.slice(at + 1).toLowerCase() : ''
}

export function normalizeDirection(raw: unknown): 'inbound' | 'outbound_muse' | 'outbound_human' | 'draft_muse' {
  const val = String(raw || '').trim().toLowerCase()
  if (['outbound_muse', 'muse', 'ai', 'ai_reply', 'auto_reply', 'auto', 'out', 'outbound', 'sent', 'reply'].includes(val)) {
    return 'outbound_muse'
  }
  if (['outbound_human', 'human', 'manual', 'sales_reply'].includes(val)) {
    return 'outbound_human'
  }
  if (['draft_muse', 'draft', 'pending_review'].includes(val)) {
    return 'draft_muse'
  }
  return 'inbound'
}

export function verifyMuseWebhookToken(request: NextRequest): boolean {
  const expected = (process.env.MUSE_WEBHOOK_SECRET || '').trim()
  if (!expected) return false
  const headerToken = (
    request.headers.get('x-muse-token') ||
    request.headers.get('x-api-key') ||
    ''
  ).trim()
  const authHeader = (request.headers.get('authorization') || '').trim()
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const queryToken = (request.nextUrl.searchParams.get('token') || '').trim()
  const candidate = headerToken || bearerToken || queryToken
  if (!candidate) return false
  const a = Buffer.from(candidate)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
