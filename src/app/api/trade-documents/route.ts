import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

function genDocNo(docType: string): string {
  const prefix = ['PI', 'CI', 'PL', 'SC'].includes(docType) ? docType : 'DOC'
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `${prefix}-${stamp}-${rand}`
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const sp = request.nextUrl.searchParams
    const docType = (sp.get('docType') || '').trim()
    const status = (sp.get('status') || '').trim()
    const search = (sp.get('search') || '').trim()

    const where: Record<string, unknown> = {}
    if (docType && docType !== 'all') where.docType = docType
    if (status && status !== 'all') where.status = status
    if (search) {
      where.OR = [
        { docNo: { contains: search } },
        { customerName: { contains: search } },
        { portOfDest: { contains: search } },
      ]
    }

    const docs = await db.tradeDocument.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
    })

    return NextResponse.json({ success: true, data: docs })
  } catch (error) {
    console.error('TradeDocuments GET error:', error)
    return NextResponse.json({ success: false, error: '加载单证列表失败' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const docType = ['PI', 'CI', 'PL', 'SC'].includes(String(body.docType || '').toUpperCase())
      ? String(body.docType).toUpperCase()
      : 'PI'

    let customerId: string | null = body.customerId || null
    let customerName = String(body.customerName || '').trim()
    let tradeTerm = String(body.tradeTerm || 'FOB')
    let currency = String(body.currency || 'USD')
    let totalAmount = Number(body.totalAmount) || 0
    let items: Array<Record<string, unknown>> = Array.isArray(body.items) ? body.items : []

    // 从报价单自动带出明细
    if (body.quotationId) {
      const q = await db.quotation.findUnique({
        where: { id: String(body.quotationId) },
        include: { items: true, customer: true },
      })
      if (q) {
        customerId = q.customerId
        customerName = q.customer?.companyName || customerName
        tradeTerm = q.tradeTerm || tradeTerm
        currency = q.currency || currency
        totalAmount = q.totalAmount
        if (items.length === 0) {
          items = q.items.map((it) => ({
            productName: it.productName,
            spec: it.productSpec || '',
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            totalPrice: it.totalPrice,
            cartons: Math.max(1, Math.ceil(it.quantity / 10)),
            grossKg: Number((it.quantity * 1.31).toFixed(2)),
            netKg: Number((it.quantity * 1.0).toFixed(2)),
            cbm: Number((Math.max(1, Math.ceil(it.quantity / 10)) * 0.033).toFixed(3)),
          }))
        }
      }
    }

    // 从订单自动带出明细
    if (body.orderId && items.length === 0) {
      const o = await db.order.findUnique({
        where: { id: String(body.orderId) },
        include: { orderItems: true, customer: true },
      })
      if (o) {
        customerId = o.customerId
        customerName = o.customer?.companyName || customerName
        currency = o.currency || currency
        totalAmount = o.totalAmount
        items = o.orderItems.map((it) => ({
          productName: it.name,
          spec: it.sku || '',
          quantity: it.quantity,
          unit: 'spool',
          unitPrice: it.unitPrice,
          totalPrice: it.amount,
          cartons: Math.max(1, Math.ceil(it.quantity / 10)),
          grossKg: Number((it.quantity * 1.31).toFixed(2)),
          netKg: Number((it.quantity * 1.0).toFixed(2)),
          cbm: Number((Math.max(1, Math.ceil(it.quantity / 10)) * 0.033).toFixed(3)),
        }))
      }
    }

    const totalCartons =
      Number(body.totalCartons) ||
      items.reduce((s, it) => s + (Number(it.cartons) || 0), 0)
    const totalGrossKg =
      Number(body.totalGrossKg) ||
      Number(items.reduce((s, it) => s + (Number(it.grossKg) || 0), 0).toFixed(2))
    const totalNetKg =
      Number(body.totalNetKg) ||
      Number(items.reduce((s, it) => s + (Number(it.netKg) || 0), 0).toFixed(2))
    const totalCbm =
      Number(body.totalCbm) ||
      Number(items.reduce((s, it) => s + (Number(it.cbm) || 0), 0).toFixed(3))

    const created = await db.tradeDocument.create({
      data: {
        docNo: String(body.docNo || '').trim() || genDocNo(docType),
        docType,
        status: 'draft',
        customerId,
        customerName: customerName || 'Valued Buyer',
        orderId: body.orderId || null,
        quotationId: body.quotationId || null,
        tradeTerm,
        currency,
        paymentTerm: String(body.paymentTerm || 'T/T 30% deposit, 70% before shipment'),
        portOfLoading: String(body.portOfLoading || 'Shenzhen / Ningbo, China'),
        portOfDest: String(body.portOfDest || ''),
        totalAmount,
        totalCartons,
        totalGrossKg,
        totalNetKg,
        totalCbm,
        itemsJson: JSON.stringify(items),
        notes: body.notes ? String(body.notes) : null,
        createdById: auth.user.id,
      },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error('TradeDocuments POST error:', error)
    return NextResponse.json({ success: false, error: '创建外贸单证失败' }, { status: 500 })
  }
}
