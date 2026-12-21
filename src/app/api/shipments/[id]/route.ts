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
    const existing = await db.shipment.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ success: false, error: '物流记录不存在' }, { status: 404 })
    }

    const events = (() => {
      try {
        return JSON.parse(existing.eventsJson || '[]')
      } catch {
        return []
      }
    })()

    if (body.status && body.status !== existing.status) {
      events.push({
        at: new Date().toISOString(),
        status: body.status,
        note: body.eventNote || `状态更新为 ${body.status}`,
        actor: auth.user.name || auth.user.email,
      })
    }

    const updated = await db.shipment.update({
      where: { id },
      data: {
        status: body.status ?? existing.status,
        trackingNo: body.trackingNo ?? existing.trackingNo,
        blNo: body.blNo ?? existing.blNo,
        containerNo: body.containerNo ?? existing.containerNo,
        eta: body.eta ? new Date(body.eta) : existing.eta,
        deliveredAt: body.status === 'delivered' ? new Date() : existing.deliveredAt,
        eventsJson: JSON.stringify(events),
        notes: body.notes !== undefined ? body.notes : existing.notes,
      },
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Shipment PATCH error:', error)
    return NextResponse.json({ success: false, error: '更新物流状态失败' }, { status: 500 })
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
    await db.shipment.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Shipment DELETE error:', error)
    return NextResponse.json({ success: false, error: '删除物流记录失败' }, { status: 500 })
  }
}
