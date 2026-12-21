import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  cleanEmail,
  extractDomain,
  normalizeDirection,
  verifyMuseWebhookToken,
} from '@/lib/muse-mail-utils'

const FREE_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'qq.com',
  '163.com',
  'icloud.com',
])

async function ingestSingleEvent(body: Record<string, unknown>) {
  const direction = normalizeDirection(body.direction)
  const mailbox = cleanEmail(body.mailbox || (direction === 'inbound' ? body.toEmail : body.fromEmail))
  const customerEmail = cleanEmail(
    body.customerEmail || (direction === 'inbound' ? body.fromEmail : body.toEmail)
  )
  if (!customerEmail) {
    return { ok: false, error: 'customerEmail 缺失或格式无效' }
  }

  const externalMessageId = String(body.externalMessageId || body.messageId || '').trim()
  if (externalMessageId) {
    const dup = await db.museMailMessage.findFirst({
      where: { externalMessageId },
      select: { id: true, threadId: true },
    })
    if (dup) {
      return { ok: true, deduplicated: true, threadId: dup.threadId, messageId: dup.id }
    }
  }

  const customerDomain = extractDomain(customerEmail)
  const subject = String(body.subject || '(No Subject)').slice(0, 300)
  const bodyText = String(body.bodyText || body.text || '').trim()
  const bodyHtml = body.bodyHtml ? String(body.bodyHtml) : null
  const snippet = bodyText.replace(/\s+/g, ' ').slice(0, 280)
  const sentAt = body.sentAt ? new Date(String(body.sentAt)) : new Date()
  const safeSentAt = Number.isNaN(sentAt.getTime()) ? new Date() : sentAt

  let thread = await db.museMailThread.findFirst({
    where: mailbox ? { customerEmail, mailbox } : { customerEmail },
  })

  let matchedCustomerId = thread?.customerId || null
  if (!matchedCustomerId && customerDomain && !FREE_DOMAINS.has(customerDomain)) {
    const cust = await db.customer.findFirst({
      where: { website: { contains: customerDomain } },
      select: { id: true },
    })
    if (cust) matchedCustomerId = cust.id
  }

  if (!thread) {
    thread = await db.museMailThread.create({
      data: {
        mailbox,
        customerEmail,
        customerDomain,
        customerName: String(body.customerName || body.fromName || '').slice(0, 120),
        company: String(body.company || '').slice(0, 180),
        country: String(body.country || '').slice(0, 80),
        customerId: matchedCustomerId,
        subjectLatest: subject,
        snippetLatest: snippet,
        lastDirection: direction,
        lastMessageAt: safeSentAt,
        messageCount: 1,
        inboundCount: direction === 'inbound' ? 1 : 0,
        museReplyCount: direction === 'outbound_muse' ? 1 : 0,
        humanReplyCount: direction === 'outbound_human' ? 1 : 0,
        unreadCount: direction === 'inbound' ? 1 : 0,
      },
    })
  } else {
    const isNewer = safeSentAt >= thread.lastMessageAt
    thread = await db.museMailThread.update({
      where: { id: thread.id },
      data: {
        mailbox: thread.mailbox || mailbox,
        customerId: thread.customerId || matchedCustomerId,
        subjectLatest: isNewer ? subject : thread.subjectLatest,
        snippetLatest: isNewer && snippet ? snippet : thread.snippetLatest,
        lastDirection: isNewer ? direction : thread.lastDirection,
        lastMessageAt: isNewer ? safeSentAt : thread.lastMessageAt,
        messageCount: { increment: 1 },
        inboundCount: direction === 'inbound' ? { increment: 1 } : undefined,
        museReplyCount: direction === 'outbound_muse' ? { increment: 1 } : undefined,
        humanReplyCount: direction === 'outbound_human' ? { increment: 1 } : undefined,
        unreadCount: direction === 'inbound' ? { increment: 1 } : undefined,
      },
    })
  }

  const msg = await db.museMailMessage.create({
    data: {
      threadId: thread.id,
      mailbox,
      externalMessageId,
      externalThreadId: String(body.externalThreadId || ''),
      direction,
      fromEmail: cleanEmail(body.fromEmail) || (direction === 'inbound' ? customerEmail : mailbox),
      fromName: String(body.fromName || '').slice(0, 120),
      toEmail: cleanEmail(body.toEmail) || (direction === 'inbound' ? mailbox : customerEmail),
      ccEmailsJson: Array.isArray(body.ccEmails) ? JSON.stringify(body.ccEmails) : null,
      subject,
      bodyText,
      bodyHtml,
      museRuleName: String(body.museRuleName || ''),
      museDecision: body.museDecision ? String(body.museDecision) : null,
      museRawMetaJson: body.meta ? JSON.stringify(body.meta) : null,
      sentAt: safeSentAt,
    },
  })

  return { ok: true, deduplicated: false, threadId: thread.id, messageId: msg.id }
}

/**
 * POST /api/muse-mail/webhook
 * 接收 Hostinger 15 邮箱同步 Worker（批量 { events: [...] }）或 Muse HTTP Webhook（单条）
 */
export async function POST(request: NextRequest) {
  if (!verifyMuseWebhookToken(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized Muse webhook token' }, { status: 401 })
  }

  try {
    const body = await request.json()
    if (Array.isArray(body?.events)) {
      let succeeded = 0
      let deduplicated = 0
      const errors: string[] = []
      for (const ev of body.events) {
        const r = await ingestSingleEvent(ev as Record<string, unknown>)
        if (r.ok) {
          succeeded++
          if (r.deduplicated) deduplicated++
        } else if (r.error) {
          errors.push(r.error)
        }
      }
      return NextResponse.json({
        success: true,
        total: body.events.length,
        succeeded,
        deduplicated,
        errors: errors.slice(0, 20),
      })
    }

    const single = await ingestSingleEvent(body as Record<string, unknown>)
    if (!single.ok) {
      return NextResponse.json({ success: false, error: single.error }, { status: 400 })
    }
    return NextResponse.json({
      success: true,
      succeeded: 1,
      deduplicated: single.deduplicated,
      data: { threadId: single.threadId, messageId: single.messageId },
    })
  } catch (error) {
    console.error('Muse mail webhook error:', error)
    return NextResponse.json({ success: false, error: 'Webhook 处理失败' }, { status: 500 })
  }
}
