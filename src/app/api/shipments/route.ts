import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

function genShipmentNo(): string {
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `SHP-${stamp}-${rand}`
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const sp = request.nextUrl.searchParams
    const status = (sp.get('status') || '').trim()
    const search = (sp.get('search') || '').trim()

    const where: Record<string, unknown> = {}
    if (status && status !== 'all') where.status = status
    if (search) {
      where.OR = [
        { shipmentNo: { contains: search } },
        { trackingNo: { contains: search } },
        { blNo: { contains: search } },
        { customerName: { contains: search } },
        { destPort: { contains: search } },
      ]
    }

    const shipments = await db.shipment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
    })

    return NextResponse.json({ success: true, data: shipments })
  } catch (error) {
    console.error('Shipments GET error:', error)
    return NextResponse.json({ success: false, error: '加载物流记录失败' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const initialEvent = {
      at: new Date().toISOString(),
      status: body.status || 'booked',
      note: body.notes || '已创建发货/订舱记录',
      actor: auth.user.name || auth.user.email,
    }

    const created = await db.shipment.create({
      data: {
        shipmentNo: String(body.shipmentNo || '').trim() || genShipmentNo(),
        orderId: body.orderId || null,
        customerId: body.customerId || null,
        customerName: String(body.customerName || '').trim(),
        carrier: String(body.carrier || 'DHL'),
        trackingNo: String(body.trackingNo || '').trim(),
        blNo: String(body.blNo || '').trim(),
        containerType: String(body.containerType || 'Express'),
        containerNo: String(body.containerNo || '').trim(),
        originPort: String(body.originPort || 'Shenzhen, China'),
        destPort: String(body.destPort || '').trim(),
        status: String(body.status || 'booked'),
        etd: body.etd ? new Date(body.etd) : null,
        eta: body.eta ? new Date(body.eta) : null,
        totalCartons: Number(body.totalCartons) || 0,
        totalWeightKg: Number(body.totalWeightKg) || 0,
        totalCbm: Number(body.totalCbm) || 0,
        freightCost: Number(body.freightCost) || 0,
        currency: String(body.currency || 'USD'),
        eventsJson: JSON.stringify([initialEvent]),
        notes: body.notes ? String(body.notes) : null,
        createdById: auth.user.id,
      },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('Shipments POST error:', error)
    return NextResponse.json({ success: false, error: '创建物流记录失败' }, { status: 500 })
  }
}
