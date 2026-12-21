import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const bundles = await db.shareBundle.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return NextResponse.json({ success: true, data: bundles })
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const title = String(body.title || '').trim()
    const skus = Array.isArray(body.skus) ? body.skus.map(String) : []
    if (!title || skus.length === 0) {
      return NextResponse.json({ success: false, error: '标题和至少 1 个耗材 SKU 必填' }, { status: 400 })
    }

    const token = randomBytes(9).toString('base64url')
    const created = await db.shareBundle.create({
      data: {
        token,
        title,
        description: String(body.description || ''),
        skusJson: JSON.stringify(skus),
        notes: String(body.notes || ''),
        createdById: auth.user.id,
      },
    })
    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('ShareBundle POST error:', error)
    return NextResponse.json({ success: false, error: '生成分享包失败' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ success: false, error: '缺少 id' }, { status: 400 })
  await db.shareBundle.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
