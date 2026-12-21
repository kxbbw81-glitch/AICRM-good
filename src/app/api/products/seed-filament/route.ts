import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { FILAMENT_CATALOG_SEED } from '@/lib/filament-catalog-seed'

/**
 * POST /api/products/seed-filament
 * 一键导入/同步 NexFab 91-SKU 3D 打印耗材标准目录到 MySQL Product 表
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json().catch(() => ({}))
    const overwrite = Boolean(body?.overwrite)

    let created = 0
    let updated = 0
    let skipped = 0

    for (const item of FILAMENT_CATALOG_SEED) {
      const existing = await db.product.findUnique({
        where: { productCode: item.sku },
        select: { id: true },
      })

      const data = {
        name: item.nameZh,
        nameEn: item.nameEn,
        model: item.model,
        category: item.category,
        specification: item.sizeSpec,
        unit: item.unit || 'spool',
        costPrice: item.costPrice,
        costCurrency: item.costCurrency || 'CNY',
        minPrice: Number((item.price * 0.88).toFixed(2)),
        standardPrice: item.price,
        hsCode: item.hsCode,
        material: item.material,
        color: item.color,
        moq: item.moq || 10,
        certifications: item.certifications,
        netWeight: item.netWeight,
        packWeight: item.packWeight,
        packLength: item.packLength,
        packWidth: item.packWidth,
        packHeight: item.packHeight,
        unitsPerCarton: item.unitsPerCarton || 10,
        tiersNoTaxJson: item.tiersNoTax ? JSON.stringify(item.tiersNoTax) : null,
        tiersTaxJson: item.tiersTax ? JSON.stringify(item.tiersTax) : null,
        description: item.descriptionZh,
        descriptionEn: item.descriptionEn,
        keywords: JSON.stringify(item.tags || []),
        isActive: true,
      }

      if (!existing) {
        await db.product.create({
          data: {
            productCode: item.sku,
            ...data,
          },
        })
        created++
      } else if (overwrite) {
        await db.product.update({
          where: { id: existing.id },
          data,
        })
        updated++
      } else {
        skipped++
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        total: FILAMENT_CATALOG_SEED.length,
        created,
        updated,
        skipped,
      },
    })
  } catch (error) {
    console.error('Seed filament catalog error:', error)
    return NextResponse.json({ success: false, error: '导入 91-SKU 耗材目录失败' }, { status: 500 })
  }
}

export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  return NextResponse.json({
    success: true,
    data: FILAMENT_CATALOG_SEED,
    total: FILAMENT_CATALOG_SEED.length,
  })
}
