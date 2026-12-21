import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

async function nextSupplierCode(): Promise<string> {
  const count = await db.supplier.count()
  for (let i = count + 1; i < count + 500; i++) {
    const code = `SUP-${String(i).padStart(4, '0')}`
    const exists = await db.supplier.findUnique({ where: { code }, select: { id: true } })
    if (!exists) return code
  }
  return `SUP-${Date.now().toString().slice(-6)}`
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const sp = request.nextUrl.searchParams
    const search = (sp.get('search') || '').trim()
    const grade = (sp.get('grade') || '').trim()
    const status = (sp.get('status') || '').trim()

    const where: Record<string, unknown> = {}
    if (grade && grade !== 'all') where.grade = grade
    if (status && status !== 'all') where.status = status
    if (search) {
      where.OR = [
        { code: { contains: search } },
        { company: { contains: search } },
        { companyFullName: { contains: search } },
        { category: { contains: search } },
        { contact: { contains: search } },
      ]
    }

    const suppliers = await db.supplier.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 300,
    })

    return NextResponse.json({ success: true, data: suppliers })
  } catch (error) {
    console.error('Suppliers GET error:', error)
    return NextResponse.json({ success: false, error: '获取供应商列表失败' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const company = String(body.company || '').trim()
    if (!company) {
      return NextResponse.json({ success: false, error: '供应商简称必填' }, { status: 400 })
    }

    const code = String(body.code || '').trim() || (await nextSupplierCode())
    const created = await db.supplier.create({
      data: {
        code,
        company,
        companyFullName: String(body.companyFullName || company).trim(),
        country: String(body.country || 'China').trim(),
        category: String(body.category || '').trim(),
        contact: String(body.contact || '').trim(),
        phone: String(body.phone || '').trim(),
        email: String(body.email || '').trim(),
        wechat: String(body.wechat || '').trim(),
        website: String(body.website || '').trim(),
        address: String(body.address || '').trim(),
        paymentTerm: String(body.paymentTerm || '').trim(),
        leadTimeDays: Number(body.leadTimeDays) || 0,
        grade: ['A', 'B', 'C', 'D'].includes(body.grade) ? body.grade : 'B',
        status: ['active', 'evaluating', 'paused'].includes(body.status) ? body.status : 'active',
        source: String(body.source || 'manual').trim(),
        remark: String(body.remark || '').trim(),
        ownerId: auth.user.id,
      },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('Suppliers POST error:', error)
    return NextResponse.json({ success: false, error: '创建供应商失败（请检查编码是否重复）' }, { status: 500 })
  }
}
