import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { verifyMuseWebhookToken } from '@/lib/muse-mail-utils'

/**
 * GET /api/muse-mail/outbox — Hostinger 同步 Worker 拉取待发邮件队列（支持 webhook token 或登录态）
 */
export async function GET(request: NextRequest) {
  const isWorker = verifyMuseWebhookToken(request)
  if (!isWorker) {
    const auth = await requireAuth()
    if (!auth.ok) return auth.response
  }

  try {
    const status = request.nextUrl.searchParams.get('status') || 'pending'
    const items = await db.museMailOutbox.findMany({
      where: status === 'all' ? {} : { status },
      orderBy: { createdAt: 'asc' },
      take: 50,
    })
    return NextResponse.json({ success: true, data: items })
  } catch (error) {
    console.error('Muse outbox GET error:', error)
    return NextResponse.json({ success: false, error: '获取发信队列失败' }, { status: 500 })
  }
}

/**
 * POST /api/muse-mail/outbox — CRM 业务员提交直连 Hostinger 回复任务到发信队列
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { threadId, subject, bodyText, ccEmails, switchToHuman } = body
    if (!threadId || !bodyText?.trim()) {
      return NextResponse.json({ success: false, error: 'threadId 和回复内容必填' }, { status: 400 })
    }

    const thread = await db.museMailThread.findUnique({ where: { id: threadId } })
    if (!thread) {
      return NextResponse.json({ success: false, error: '会话不存在' }, { status: 404 })
    }

    const item = await db.museMailOutbox.create({
      data: {
        threadId: thread.id,
        mailbox: thread.mailbox || auth.user.email,
        toEmail: thread.customerEmail,
        ccEmailsJson: Array.isArray(ccEmails) ? JSON.stringify(ccEmails) : null,
        subject: String(subject || `Re: ${thread.subjectLatest}`).slice(0, 300),
        bodyText: String(bodyText).trim(),
        displayName: auth.user.name || 'NexFab 3D Sales',
        status: 'pending',
        createdBy: auth.user.id,
        createdByName: auth.user.name || auth.user.email,
      },
    })

    if (switchToHuman !== false) {
      await db.museMailThread.update({
        where: { id: thread.id },
        data: {
          takeoverStatus: 'human_takeover',
          takeoverBy: auth.user.name || auth.user.email,
          takeoverAt: new Date(),
        },
      })
    }

    return NextResponse.json({ success: true, data: item }, { status: 201 })
  } catch (error) {
    console.error('Muse outbox POST error:', error)
    return NextResponse.json({ success: false, error: '提交发信队列失败' }, { status: 500 })
  }
}

/**
 * PATCH /api/muse-mail/outbox — Hostinger 同步 Worker 回报发送结果 (sent / failed)
 */
export async function PATCH(request: NextRequest) {
  if (!verifyMuseWebhookToken(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized worker token' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const { id, status, errorMessage, externalMessageId } = body
    if (!id || !['sent', 'failed', 'sending'].includes(status)) {
      return NextResponse.json({ success: false, error: '参数无效' }, { status: 400 })
    }

    const updated = await db.museMailOutbox.update({
      where: { id },
      data: {
        status,
        errorMessage: errorMessage ? String(errorMessage) : null,
        sentAt: status === 'sent' ? new Date() : undefined,
      },
    })

    if (status === 'sent') {
      await db.museMailMessage.create({
        data: {
          threadId: updated.threadId,
          mailbox: updated.mailbox,
          externalMessageId: String(externalMessageId || `outbox_${updated.id}`),
          direction: 'outbound_human',
          fromEmail: updated.mailbox,
          fromName: updated.displayName || updated.createdByName,
          toEmail: updated.toEmail,
          ccEmailsJson: updated.ccEmailsJson,
          subject: updated.subject,
          bodyText: updated.bodyText,
          sentAt: new Date(),
        },
      })
      await db.museMailThread.update({
        where: { id: updated.threadId },
        data: {
          lastDirection: 'outbound_human',
          lastMessageAt: new Date(),
          messageCount: { increment: 1 },
          humanReplyCount: { increment: 1 },
          snippetLatest: updated.bodyText.replace(/\s+/g, ' ').slice(0, 280),
        },
      })
    }

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Muse outbox PATCH error:', error)
    return NextResponse.json({ success: false, error: '更新发信状态失败' }, { status: 500 })
  }
}
