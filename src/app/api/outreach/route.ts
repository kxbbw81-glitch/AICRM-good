import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

interface SequenceStep {
  stepNo: number
  delayDays: number
  subject: string
  body: string
}

function renderTemplate(tpl: string, vars: { name: string; company: string }): string {
  return tpl
    .replace(/\{\{\s*name\s*\}\}/gi, vars.name || 'there')
    .replace(/\{\{\s*company\s*\}\}/gi, vars.company || 'your team')
}

export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const sequences = await db.outreachSequence.findMany({
    include: { recipients: { orderBy: { createdAt: 'desc' }, take: 100 } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  return NextResponse.json({ success: true, data: sequences })
}

/**
 * POST /api/outreach — 创建多轮开发信序列
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const name = String(body.name || '').trim()
    if (!name) return NextResponse.json({ success: false, error: '序列名称必填' }, { status: 400 })

    const defaultSteps: SequenceStep[] = [
      {
        stepNo: 1,
        delayDays: 0,
        subject: '3D Printing Filament Factory Direct Supply for {{company}} (PLA+ / PETG / ABS)',
        body: 'Hi {{name}},\n\nWe are NexFab 3D, a direct manufacturer of 91+ SKU 3D printing filaments (PLA+, PETG, ABS, ASA, TPU, Carbon Fiber) with RoHS/REACH certification.\n\nWould you like our latest FOB price list and free 1kg sample spools for testing?\n\nBest regards,\nNexFab 3D Export Team',
      },
      {
        stepNo: 2,
        delayDays: 4,
        subject: 'Re: Sample & TDS Sheets for {{company}}',
        body: 'Hi {{name}},\n\nJust following up on my previous email. We can ship mixed-color trial cartons (10 spools/carton) within 48 hours.\n\nLet me know which materials you are currently sourcing and I will send the TDS & tiered quotation.\n\nBest regards,\nNexFab 3D',
      },
      {
        stepNo: 3,
        delayDays: 9,
        subject: 'Quick check-in — 3D filament supply partner',
        body: 'Hi {{name}},\n\nNo rush at all—if you ever need a backup factory for 3D printing filaments with stable ±0.02mm tolerance, feel free to reply anytime.\n\nBest regards,\nNexFab 3D',
      },
    ]

    const steps = Array.isArray(body.steps) && body.steps.length > 0 ? body.steps : defaultSteps
    const created = await db.outreachSequence.create({
      data: {
        name,
        mailbox: String(body.mailbox || auth.user.email || '').trim(),
        status: 'active',
        stepsJson: JSON.stringify(steps),
        ownerId: auth.user.id,
      },
      include: { recipients: true },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('Outreach POST error:', error)
    return NextResponse.json({ success: false, error: '创建开发信序列失败' }, { status: 500 })
  }
}

/**
 * PATCH /api/outreach — 添加收件人或一键将下一轮开发信推送至 Hostinger 发信队列
 */
export async function PATCH(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { action, sequenceId } = body
    const seq = await db.outreachSequence.findUnique({
      where: { id: String(sequenceId) },
      include: { recipients: true },
    })
    if (!seq) return NextResponse.json({ success: false, error: '开发信序列不存在' }, { status: 404 })

    if (action === 'add_recipients') {
      const list = Array.isArray(body.recipients) ? body.recipients : []
      let added = 0
      for (const r of list) {
        const email = String(r.email || '').trim().toLowerCase()
        if (!email || !email.includes('@')) continue
        const dup = seq.recipients.some((x) => x.email === email)
        if (dup) continue
        await db.outreachRecipient.create({
          data: {
            sequenceId: seq.id,
            email,
            name: String(r.name || email.split('@')[0]),
            company: String(r.company || email.split('@')[1] || ''),
            currentStep: 0,
            status: 'pending',
            nextSendAt: new Date(),
          },
        })
        added++
      }
      return NextResponse.json({ success: true, added })
    }

    if (action === 'dispatch_next') {
      const steps: SequenceStep[] = JSON.parse(seq.stepsJson || '[]')
      if (steps.length === 0) {
        return NextResponse.json({ success: false, error: '序列未配置邮件轮次' }, { status: 400 })
      }
      let queued = 0
      for (const rec of seq.recipients) {
        if (['replied', 'bounced', 'unsubscribed'].includes(rec.status)) continue
        const nextStep = steps[rec.currentStep]
        if (!nextStep) continue

        const subject = renderTemplate(nextStep.subject, { name: rec.name, company: rec.company })
        const bodyText = renderTemplate(nextStep.body, { name: rec.name, company: rec.company })

        // 确保存在 MuseMailThread 并写入 Hostinger 发信队列
        let thread = await db.museMailThread.findFirst({ where: { customerEmail: rec.email } })
        if (!thread) {
          thread = await db.museMailThread.create({
            data: {
              mailbox: seq.mailbox || auth.user.email,
              customerEmail: rec.email,
              customerDomain: rec.email.split('@')[1] || '',
              customerName: rec.name,
              company: rec.company,
              subjectLatest: subject,
              snippetLatest: bodyText.slice(0, 200),
              lastDirection: 'outbound_human',
              lastMessageAt: new Date(),
              ownerId: auth.user.id,
            },
          })
        }

        await db.museMailOutbox.create({
          data: {
            threadId: thread.id,
            mailbox: seq.mailbox || auth.user.email,
            toEmail: rec.email,
            subject,
            bodyText,
            displayName: auth.user.name || 'NexFab 3D Export',
            status: 'pending',
            createdBy: auth.user.id,
            createdByName: auth.user.name || auth.user.email,
          },
        })

        const nextStepIdx = rec.currentStep + 1
        const upcoming = steps[nextStepIdx]
        await db.outreachRecipient.update({
          where: { id: rec.id },
          data: {
            currentStep: nextStepIdx,
            status: 'sent',
            lastSentAt: new Date(),
            nextSendAt: upcoming ? new Date(Date.now() + upcoming.delayDays * 86400_000) : null,
          },
        })
        queued++
      }

      if (queued > 0) {
        await db.outreachSequence.update({
          where: { id: seq.id },
          data: { sentCount: { increment: queued } },
        })
      }
      return NextResponse.json({ success: true, queued })
    }

    return NextResponse.json({ success: false, error: '未知操作' }, { status: 400 })
  } catch (error) {
    console.error('Outreach PATCH error:', error)
    return NextResponse.json({ success: false, error: '执行开发信操作失败' }, { status: 500 })
  }
}
