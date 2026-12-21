import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

/**
 * POST /api/customers/pool
 * 客户公池操作：{ action: 'claim' | 'release', customerId }
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { action, customerId } = body
    if (!customerId || !['claim', 'release'].includes(action)) {
      return NextResponse.json({ success: false, error: '参数无效' }, { status: 400 })
    }

    if (action === 'claim') {
      const updated = await db.customer.update({
        where: { id: String(customerId) },
        data: {
          isInPool: false,
          poolEnteredAt: null,
          ownerId: auth.user.id,
          lastContactAt: new Date(),
        },
      })
      return NextResponse.json({ success: true, data: updated })
    }

    const updated = await db.customer.update({
      where: { id: String(customerId) },
      data: {
        isInPool: true,
        poolEnteredAt: new Date(),
        ownerId: null,
      },
    })
    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Customer pool action error:', error)
    return NextResponse.json({ success: false, error: '客户公池操作失败' }, { status: 500 })
  }
}
