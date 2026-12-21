import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const rules = await db.autoReplyRule.findMany({ orderBy: { createdAt: 'desc' } })
  const wecomRow = await db.aiSetting.findUnique({ where: { key: 'notify.wecomWebhook' } })
  return NextResponse.json({
    success: true,
    data: rules,
    wecomWebhook: wecomRow?.value || '',
  })
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()

    if (body.action === 'save_wecom') {
      const url = String(body.wecomWebhook || '').trim()
      await db.aiSetting.upsert({
        where: { key: 'notify.wecomWebhook' },
        update: { value: url },
        create: { key: 'notify.wecomWebhook', value: url },
      })
      return NextResponse.json({ success: true })
    }

    if (body.action === 'test_wecom') {
      const url = String(body.wecomWebhook || '').trim()
      if (!url) return NextResponse.json({ success: false, error: '请先填写企业微信机器人 Webhook 地址' }, { status: 400 })
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          msgtype: 'markdown',
          markdown: {
            content: `**NexFab 3D AI CRM 连通测试成功**\n> 操作人：${auth.user.name || auth.user.email}\n> 后续 A 级高意向询盘、低毛利审批与逾期回款将自动推送到本群。`,
          },
        }),
      })
      if (!res.ok) throw new Error(`企微返回 HTTP ${res.status}`)
      return NextResponse.json({ success: true })
    }

    const name = String(body.name || '').trim()
    const replyTemplate = String(body.replyTemplate || '').trim()
    if (!name || !replyTemplate) {
      return NextResponse.json({ success: false, error: '规则名称与回复模板必填' }, { status: 400 })
    }

    const created = await db.autoReplyRule.create({
      data: {
        name,
        channel: ['email', 'whatsapp', 'website'].includes(body.channel) ? body.channel : 'email',
        keywords: String(body.keywords || ''),
        replyTemplate,
        enabled: true,
      },
    })
    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('AutoReply POST error:', error)
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : '保存失败' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const body = await request.json()
  const updated = await db.autoReplyRule.update({
    where: { id: String(body.id) },
    data: { enabled: Boolean(body.enabled) },
  })
  return NextResponse.json({ success: true, data: updated })
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ success: false, error: '缺少 id' }, { status: 400 })
  await db.autoReplyRule.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
