import { createHmac, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { prepareEncryptedContact } from '@/lib/contact-pii'

function verifySignature(rawBody: string, request: NextRequest): boolean {
  const secret = (process.env.WEBSITE_LEAD_HMAC_SECRET || process.env.MUSE_WEBHOOK_SECRET || '').trim()
  if (!secret) return true // 未配置密钥时允许内网测试
  const sig = (request.headers.get('x-nexfab-signature') || '').trim()
  const token = (request.headers.get('x-api-key') || '').trim()
  if (token && token === secret) return true
  if (!sig) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex')
  const a = Buffer.from(sig.replace(/^sha256=/, ''))
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * GET /api/webhooks/website-leads — 查看通过官网表单进入的询盘列表
 */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const list = await db.inquiry.findMany({
    where: { source: 'website' },
    include: { customer: { select: { id: true, companyName: true, country: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return NextResponse.json({ success: true, data: list })
}

/**
 * POST /api/webhooks/website-leads — 接收 nexfab3d.com 等官网表单询盘（支持 HMAC-SHA256 签名）
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    // 允许已登录用户从 CRM 内部点击“测试推送”
    const authCheck = await requireAuth()
    if (!authCheck.ok && !verifySignature(rawBody, request)) {
      return NextResponse.json({ success: false, error: 'Invalid HMAC signature' }, { status: 401 })
    }

    const body = JSON.parse(rawBody)
    const email = String(body.email || '').trim().toLowerCase()
    const name = String(body.name || email.split('@')[0] || 'Website Visitor').trim()
    const companyName = String(body.company || body.companyName || email.split('@')[1] || name).trim()
    const country = String(body.country || '').trim() || null
    const subject = String(body.subject || `Website Inquiry from ${companyName}`).slice(0, 200)
    const content = String(body.message || body.content || '').trim()

    let customer = await db.customer.findFirst({ where: { companyName } })
    if (!customer) {
      customer = await db.customer.create({
        data: {
          companyName,
          country,
          source: 'website',
          customerLevel: 'B',
          status: 'active',
          isInPool: true,
          poolEnteredAt: new Date(),
        },
      })
    }

    if (email) {
      const contactData = prepareEncryptedContact({
        customerId: customer.id,
        name,
        email,
        phone: body.phone ? String(body.phone) : undefined,
        whatsapp: body.whatsapp ? String(body.whatsapp) : undefined,
      })
      const dup = contactData.emailHash
        ? await db.contact.findFirst({ where: { customerId: customer.id, emailHash: contactData.emailHash } })
        : null
      if (!dup) {
        await db.contact.create({ data: contactData })
      }
    }

    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12)
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
    const inquiry = await db.inquiry.create({
      data: {
        inquiryNo: `WEB-${stamp}-${rand}`,
        customerId: customer.id,
        source: 'website',
        subject,
        content,
        status: 'new',
        priority: 'high',
        isInPool: true,
        poolEnteredAt: new Date(),
      },
    })

    return NextResponse.json({ success: true, data: { inquiryId: inquiry.id, inquiryNo: inquiry.inquiryNo, customerId: customer.id } }, { status: 201 })
  } catch (error) {
    console.error('Website leads webhook error:', error)
    return NextResponse.json({ success: false, error: '官网询盘入库失败' }, { status: 500 })
  }
}
