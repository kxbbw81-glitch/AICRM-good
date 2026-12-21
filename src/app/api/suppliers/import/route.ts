import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

/**
 * POST /api/suppliers/import
 * 批量导入供应商（支持前端解析 CSV/Excel 后提交 rows 数组）
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const rows = Array.isArray(body?.rows) ? body.rows : []
    if (rows.length === 0) {
      return NextResponse.json({ success: false, error: '导入数据不能为空' }, { status: 400 })
    }

    let created = 0
    let updated = 0
    let skipped = 0
    const errors: string[] = []
    let seq = (await db.supplier.count()) + 1

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>
      const company = String(r.company || r['供应商简称'] || r['公司名称'] || '').trim()
      if (!company) {
        skipped++
        continue
      }

      const rawCode = String(r.code || r['供应商编码'] || '').trim()
      const existing = rawCode
        ? await db.supplier.findUnique({ where: { code: rawCode } })
        : await db.supplier.findFirst({ where: { company } })

      const payload = {
        company,
        companyFullName: String(r.companyFullName || r['法定全称'] || company).trim(),
        country: String(r.country || r['国家/地区'] || 'China').trim(),
        category: String(r.category || r['供应品类'] || '').trim(),
        contact: String(r.contact || r['联系人'] || '').trim(),
        phone: String(r.phone || r['电话'] || '').trim(),
        email: String(r.email || r['邮箱'] || '').trim(),
        wechat: String(r.wechat || r['微信/WhatsApp'] || '').trim(),
        website: String(r.website || r['官网'] || '').trim(),
        address: String(r.address || r['地址'] || '').trim(),
        paymentTerm: String(r.paymentTerm || r['结算方式'] || '').trim(),
        leadTimeDays: Number(r.leadTimeDays || r['交期(天)'] || 0) || 0,
        grade: ['A', 'B', 'C', 'D'].includes(String(r.grade || r['等级'] || '').toUpperCase())
          ? String(r.grade || r['等级']).toUpperCase()
          : 'B',
        status: ['active', 'evaluating', 'paused'].includes(String(r.status || r['状态'] || ''))
          ? String(r.status || r['状态'])
          : 'active',
        source: 'batch_import',
        remark: String(r.remark || r['备注'] || '').trim(),
      }

      try {
        if (existing) {
          await db.supplier.update({ where: { id: existing.id }, data: payload })
          updated++
        } else {
          const code = rawCode || `SUP-${String(seq++).padStart(4, '0')}`
          await db.supplier.create({
            data: { code, ...payload, ownerId: auth.user.id },
          })
          created++
        }
      } catch (err: unknown) {
        errors.push(`第 ${i + 1} 行 (${company}): ${err instanceof Error ? err.message : '导入失败'}`)
      }
    }

    return NextResponse.json({
      success: true,
      data: { total: rows.length, created, updated, skipped, errors: errors.slice(0, 20) },
    })
  } catch (error) {
    console.error('Suppliers import error:', error)
    return NextResponse.json({ success: false, error: '批量导入供应商失败' }, { status: 500 })
  }
}
