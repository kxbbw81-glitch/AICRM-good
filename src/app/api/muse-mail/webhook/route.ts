import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  cleanEmail,
  extractDomain,
  normalizeDirection,
  verifyMuseWebhookToken,
} from '@/lib/muse-mail-utils'

/**
 * POST /api/muse-mail/webhook
 * 接收 Hostinger 15 邮箱同步 Worker 或 Muse HTTP Webhook 推送的邮件消息
 */
export async function POST(request: NextRequest) {
  if (!verifyMuseWebhookToken(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized Muse webhook token' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const direction = normalizeDirection(body.direction)
    const mailbox = cleanEmail(body.mailbox || (direction === 'inbound' ? body.toEmail : body.fromEmail))
    const customerEmail = cleanEmail(
      body.customerEmail || (direction === 'inbound' ? body.fromEmail : body.toEmail)
    )
    if (!customerEmail) {
      return NextResponse.json({ success: false, error: 'customerEmail 缺失或格式无效' }, { status: 400 })
    }

    const externalMessageId = String(body.externalMessageId || body.messageId || '').trim()
    if (externalMessageId) {
      const dup = await db.museMailMessage.findFirst({
        where: { externalMessageId },
        select: { id: true, threadId: true },
      })
      if (dup) {
        return NextResponse.json({ success: true, deduplicated: true, data: dup })
      }
    }

    const customerDomain = extractDomain(customerEmail)
    const subject = String(body.subject || '(No Subject)').slice(0, 300)
    const bodyText = String(body.bodyText || body.text || '').trim()
    const bodyHtml = body.bodyHtml ? String(body.bodyHtml) : null
    const snippet = bodyText.replace(/\s+/g, ' ').slice(0, 280)
    const sentAt = body.sentAt ? new Date(body.sentAt) : new Date()
    const safeSentAt = Number.isNaN(sentAt.getTime()) ? new Date() : sentAt

    // 查找或创建会话 Thread（按 customerEmail + mailbox 归并）
    let thread = await db.museMailThread.findFirst({
      where: mailbox ? { customerEmail, mailbox } : { customerEmail },
    })

    // 自动匹配既有客户（按网站域名或联系人邮箱）
    let matchedCustomerId = thread?.customerId || null
    if (!matchedCustomerId && customerDomain) {
      const freeDomains = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'qq.com', '163.com', 'icloud.com'])
      if (!freeDomains.has(customerDomain)) {
        const cust = await db.customer.findFirst({
          where: { website: { contains: customerDomain } },
          select: { id: true },
        })
        if (cust) matchedCustomerId = cust.id
      }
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

    return NextResponse.json({
      success: true,
      data: { threadId: thread.id, messageId: msg.id },
    })
  } catch (error) {
    console.error('Muse mail webhook error:', error)
    return NextResponse.json({ success: false, error: 'Webhook 处理失败' }, { status: 500 })
  }
}
