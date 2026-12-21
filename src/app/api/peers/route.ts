import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const sp = request.nextUrl.searchParams
    const search = (sp.get('search') || '').trim()
    const relationType = (sp.get('relationType') || '').trim()

    const where: Record<string, unknown> = {}
    if (relationType && relationType !== 'all') where.relationType = relationType
    if (search) {
      where.OR = [
        { code: { contains: search } },
        { company: { contains: search } },
        { category: { contains: search } },
        { contact: { contains: search } },
      ]
    }

    const peers = await db.peer.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 300,
    })
    return NextResponse.json({ success: true, data: peers })
  } catch (error) {
    console.error('Peers GET error:', error)
    return NextResponse.json({ success: false, error: '加载同行列表失败' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const company = String(body.company || '').trim()
    if (!company) {
      return NextResponse.json({ success: false, error: '同行公司名称必填' }, { status: 400 })
    }
    const count = await db.peer.count()
    const code = String(body.code || '').trim() || `PEER-${String(count + 1).padStart(4, '0')}`
    const created = await db.peer.create({
      data: {
        code,
        company,
        country: String(body.country || 'China').trim(),
        category: String(body.category || '').trim(),
        relationType: ['competitor', 'partner', 'trader'].includes(body.relationType)
          ? body.relationType
          : 'competitor',
        contact: String(body.contact || '').trim(),
        phone: String(body.phone || '').trim(),
        email: String(body.email || '').trim(),
        wechat: String(body.wechat || '').trim(),
        website: String(body.website || '').trim(),
        priceRange: String(body.priceRange || '').trim(),
        strengths: String(body.strengths || '').trim(),
        remark: String(body.remark || '').trim(),
        ownerId: auth.user.id,
      },
    })
    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('Peers POST error:', error)
    return NextResponse.json({ success: false, error: '创建同行失败' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  try {
    const id = request.nextUrl.searchParams.get('id')
    if (!id) return NextResponse.json({ success: false, error: '缺少 id' }, { status: 400 })
    await db.peer.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch {
    return NextResponse.json({ success: false, error: '删除同行失败' }, { status: 500 })
  }
}
