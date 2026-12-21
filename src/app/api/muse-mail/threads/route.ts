import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const sp = request.nextUrl.searchParams
    const search = (sp.get('search') || '').trim()
    const mailbox = (sp.get('mailbox') || '').trim()
    const intentGrade = (sp.get('intentGrade') || '').trim()
    const takeoverStatus = (sp.get('takeoverStatus') || '').trim()

    const where: Record<string, unknown> = {}
    if (mailbox && mailbox !== 'all') where.mailbox = mailbox
    if (intentGrade && intentGrade !== 'all') where.intentGrade = intentGrade
    if (takeoverStatus && takeoverStatus !== 'all') where.takeoverStatus = takeoverStatus
    if (search) {
      where.OR = [
        { customerEmail: { contains: search } },
        { customerName: { contains: search } },
        { company: { contains: search } },
        { subjectLatest: { contains: search } },
        { mailbox: { contains: search } },
      ]
    }

    const [threads, totalCount, highIntentCount, humanTakeoverCount, pendingOutboxCount, mailboxes] =
      await Promise.all([
        db.museMailThread.findMany({
          where,
          orderBy: { lastMessageAt: 'desc' },
          take: 100,
        }),
        db.museMailThread.count(),
        db.museMailThread.count({ where: { intentGrade: { in: ['A', 'B'] } } }),
        db.museMailThread.count({ where: { takeoverStatus: 'human_takeover' } }),
        db.museMailOutbox.count({ where: { status: 'pending' } }),
        db.museMailThread.findMany({
          distinct: ['mailbox'],
          select: { mailbox: true },
          where: { mailbox: { not: '' } },
        }),
      ])

    return NextResponse.json({
      success: true,
      data: threads,
      stats: {
        totalCount,
        highIntentCount,
        humanTakeoverCount,
        pendingOutboxCount,
      },
      mailboxes: mailboxes.map((m) => m.mailbox).filter(Boolean).sort(),
    })
  } catch (error) {
    console.error('Muse mail threads GET error:', error)
    return NextResponse.json({ success: false, error: '加载邮件会话失败' }, { status: 500 })
  }
}
