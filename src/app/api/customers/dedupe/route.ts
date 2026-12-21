import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(ltd|llc|inc|gmbh|co|corp|limited|company|3d)\b/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
    .trim()
}

function normDomain(url: string | null): string {
  if (!url) return ''
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`)
    return u.hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return ''
  }
}

/**
 * GET /api/customers/dedupe — 扫描疑似重复客户分组（按规范化公司名 / 官网域名）
 */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const customers = await db.customer.findMany({
      include: {
        owner: { select: { name: true } },
        _count: { select: { contacts: true, inquiries: true, quotations: true, orders: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 1000,
    })

    const groups = new Map<string, { reason: string; key: string; items: typeof customers }>()

    for (const c of customers) {
      const kName = normName(c.companyName)
      if (kName.length >= 3) {
        const gKey = `name:${kName}`
        if (!groups.has(gKey)) groups.set(gKey, { reason: '公司名称高度相似', key: c.companyName, items: [] })
        groups.get(gKey)!.items.push(c)
      }
      const kDom = normDomain(c.website)
      if (kDom) {
        const gKey = `domain:${kDom}`
        if (!groups.has(gKey)) groups.set(gKey, { reason: '官网域名相同', key: kDom, items: [] })
        groups.get(gKey)!.items.push(c)
      }
    }

    const duplicates = Array.from(groups.values()).filter((g) => g.items.length > 1)
    return NextResponse.json({ success: true, data: duplicates, totalGroups: duplicates.length })
  } catch (error) {
    console.error('Customer dedupe GET error:', error)
    return NextResponse.json({ success: false, error: '客户查重扫描失败' }, { status: 500 })
  }
}

/**
 * POST /api/customers/dedupe — 合并重复客户，将所有关联业务记录迁移到 keepId
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const keepId = String(body.keepId || '')
    const mergeIds: string[] = Array.isArray(body.mergeIds)
      ? body.mergeIds.map(String).filter((id: string) => id && id !== keepId)
      : []

    if (!keepId || mergeIds.length === 0) {
      return NextResponse.json({ success: false, error: '请指定主客户与待合并客户' }, { status: 400 })
    }

    await db.$transaction(async (tx) => {
      await tx.contact.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.inquiry.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.opportunity.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.quotation.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.order.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.sample.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.followupTask.updateMany({ where: { customerId: { in: mergeIds } }, data: { customerId: keepId } })
      await tx.customer.deleteMany({ where: { id: { in: mergeIds } } })
    })

    return NextResponse.json({ success: true, mergedCount: mergeIds.length })
  } catch (error) {
    console.error('Customer dedupe merge error:', error)
    return NextResponse.json({ success: false, error: '合并客户失败' }, { status: 500 })
  }
}
