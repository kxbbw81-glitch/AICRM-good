import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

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
    if (typeof body.status === 'string') data.status = body.status
    if (typeof body.portOfDest === 'string') data.portOfDest = body.portOfDest
    if (typeof body.paymentTerm === 'string') data.paymentTerm = body.paymentTerm
    if (typeof body.notes === 'string') data.notes = body.notes

    const updated = await db.tradeDocument.update({ where: { id }, data })
    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('TradeDocument PATCH error:', error)
    return NextResponse.json({ success: false, error: '更新单证失败' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const { id } = await context.params
    await db.tradeDocument.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('TradeDocument DELETE error:', error)
    return NextResponse.json({ success: false, error: '删除单证失败' }, { status: 500 })
  }
}
