import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const { id } = await context.params
    const thread = await db.museMailThread.findUnique({
      where: { id },
      include: {
        messages: { orderBy: { sentAt: 'asc' } },
        outboxItems: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    })
    if (!thread) {
      return NextResponse.json({ success: false, error: '会话不存在' }, { status: 404 })
    }
    if (thread.unreadCount > 0) {
      await db.museMailThread.update({ where: { id }, data: { unreadCount: 0 } })
    }
    return NextResponse.json({ success: true, data: thread })
  } catch (error) {
    console.error('Muse mail thread detail error:', error)
    return NextResponse.json({ success: false, error: '加载会话详情失败' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const { id } = await context.params
    const body = await request.json()
    const data: Record<string, unknown> = {}

    if (typeof body.takeoverStatus === 'string') {
      data.takeoverStatus = body.takeoverStatus
      if (body.takeoverStatus === 'human_takeover') {
        data.takeoverBy = auth.user.name || auth.user.email
        data.takeoverAt = new Date()
      }
    }
    if (typeof body.takeoverReason === 'string') data.takeoverReason = body.takeoverReason
    if (typeof body.intentGrade === 'string') data.intentGrade = body.intentGrade
    if (typeof body.stageLabel === 'string') data.stageLabel = body.stageLabel
    if (typeof body.company === 'string') data.company = body.company
    if (typeof body.country === 'string') data.country = body.country
    if (typeof body.customerId === 'string') data.customerId = body.customerId || null

    const updated = await db.museMailThread.update({
      where: { id },
      data,
    })
    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Muse mail thread PATCH error:', error)
    return NextResponse.json({ success: false, error: '更新会话状态失败' }, { status: 500 })
  }
}
