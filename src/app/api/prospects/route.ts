import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { prepareEncryptedContact } from '@/lib/contact-pii'

function extractDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`)
    return u.hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return ''
  }
}

async function probeWebsite(rawUrl: string) {
  const url = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NexFabLeadBot/1.0)' },
    })
    const html = await res.text()
    const titleMatch = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : ''

    const emailMatches = html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []
    const emails = Array.from(
      new Set(
        emailMatches
          .map((e) => e.toLowerCase())
          .filter((e) => !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/.test(e) && !e.includes('example.com'))
      )
    ).slice(0, 10)

    const phoneMatches = html.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}/g) || []
    const phones = Array.from(
      new Set(phoneMatches.map((p) => p.trim()).filter((p) => p.replace(/\D/g, '').length >= 8 && p.replace(/\D/g, '').length <= 15))
    ).slice(0, 5)

    const socialMatches = html.match(/https?:\/\/(?:www\.)?(?:linkedin\.com|facebook\.com|instagram\.com|youtube\.com|x\.com|twitter\.com)\/[^\s"'<>]+/gi) || []
    const socials = Array.from(new Set(socialMatches)).slice(0, 6)

    return { ok: true, title, emails, phones, socials }
  } catch (e: unknown) {
    return {
      ok: false,
      title: '',
      emails: [] as string[],
      phones: [] as string[],
      socials: [] as string[],
      error: e instanceof Error ? e.message : '抓取超时或被目标站点拒绝',
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const status = (request.nextUrl.searchParams.get('status') || '').trim()
  const search = (request.nextUrl.searchParams.get('search') || '').trim()
  const where: Record<string, unknown> = {}
  if (status && status !== 'all') where.status = status
  if (search) {
    where.OR = [
      { company: { contains: search } },
      { domain: { contains: search } },
      { country: { contains: search } },
    ]
  }

  const leads = await db.prospectLead.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return NextResponse.json({ success: true, data: leads })
}

/**
 * POST /api/prospects — 官网邮箱探测并保存潜在线索
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const website = String(body.website || '').trim()
    const domain = extractDomain(website)
    let company = String(body.company || '').trim()
    const country = String(body.country || '').trim()
    const industry = String(body.industry || '3D Printing').trim()

    let emails: string[] = Array.isArray(body.emails) ? body.emails : []
    let phones: string[] = Array.isArray(body.phones) ? body.phones : []
    let socials: string[] = []
    let aiSummary = ''
    let status = 'new'

    if (website && body.probe !== false) {
      const probed = await probeWebsite(website)
      if (probed.ok) {
        emails = Array.from(new Set([...emails, ...probed.emails]))
        phones = Array.from(new Set([...phones, ...probed.phones]))
        socials = probed.socials
        if (!company && probed.title) company = probed.title.slice(0, 120)
        aiSummary = `官网标题：${probed.title || domain}；探测到 ${emails.length} 个邮箱、${phones.length} 个电话、${socials.length} 个社媒链接`
        status = 'probed'
      } else {
        aiSummary = `官网自动抓取未返回正文（${probed.error}），已登记域名供人工/外部跟进`
      }
    }

    if (!company) company = domain || '未命名潜在客户'

    const created = await db.prospectLead.create({
      data: {
        company,
        website: website ? (website.startsWith('http') ? website : `https://${website}`) : '',
        domain,
        country,
        industry,
        emailsJson: JSON.stringify(emails),
        phonesJson: JSON.stringify(phones),
        socialsJson: JSON.stringify(socials),
        source: website ? 'website_probe' : 'manual',
        status,
        aiSummary,
        ownerId: auth.user.id,
      },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('Prospects POST error:', error)
    return NextResponse.json({ success: false, error: '官网探测失败' }, { status: 500 })
  }
}

/**
 * PATCH /api/prospects — 一键转入正式客户库（自动去重 + 联系人 PII 加密）或标记忽略
 */
export async function PATCH(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { id, action } = body
    const lead = await db.prospectLead.findUnique({ where: { id: String(id) } })
    if (!lead) return NextResponse.json({ success: false, error: '线索不存在' }, { status: 404 })

    if (action === 'ignore') {
      const updated = await db.prospectLead.update({ where: { id: lead.id }, data: { status: 'ignored' } })
      return NextResponse.json({ success: true, data: updated })
    }

    if (action === 'convert') {
      let customer = await db.customer.findFirst({
        where: lead.domain
          ? { OR: [{ companyName: lead.company }, { website: { contains: lead.domain } }] }
          : { companyName: lead.company },
      })
      if (!customer) {
        customer = await db.customer.create({
          data: {
            companyName: lead.company,
            website: lead.website || null,
            country: lead.country || null,
            industry: lead.industry || '3D Printing',
            customerLevel: 'C',
            source: 'lead_finder',
            notes: lead.aiSummary || null,
            ownerId: auth.user.id,
          },
        })
      }

      const emails: string[] = JSON.parse(lead.emailsJson || '[]')
      const phones: string[] = JSON.parse(lead.phonesJson || '[]')
      for (const email of emails.slice(0, 3)) {
        const contactData = prepareEncryptedContact({
          customerId: customer.id,
          name: email.split('@')[0],
          email,
          phone: phones[0] || undefined,
        })
        const dup = contactData.emailHash
          ? await db.contact.findFirst({ where: { customerId: customer.id, emailHash: contactData.emailHash } })
          : null
        if (!dup) {
          await db.contact.create({ data: contactData })
        }
      }

      const updated = await db.prospectLead.update({
        where: { id: lead.id },
        data: { status: 'converted', convertedCustomerId: customer.id },
      })
      return NextResponse.json({ success: true, data: updated, customerId: customer.id })
    }

    return NextResponse.json({ success: false, error: '未知操作' }, { status: 400 })
  } catch (error) {
    console.error('Prospects PATCH error:', error)
    return NextResponse.json({ success: false, error: '线索转化失败' }, { status: 500 })
  }
}
