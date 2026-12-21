import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { prepareEncryptedContact } from '@/lib/contact-pii'

/**
 * POST /api/customers/import-graded
 * 邮件客户分级批量导入（支持 A/B/C/D 意向分级，自动按邮箱/公司去重并走 PII 加密入库）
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

    for (const raw of rows) {
      const r = raw as Record<string, unknown>
      const email = String(r.email || r['邮箱'] || '').trim().toLowerCase()
      const companyName = String(r.companyName || r.company || r['公司名称'] || email.split('@')[1] || '').trim()
      if (!companyName && !email) {
        skipped++
        continue
      }

      const rawGrade = String(r.grade || r.customerLevel || r['意向等级'] || r['等级'] || 'C').trim().toUpperCase()
      const customerLevel = ['A', 'B', 'C', 'D'].includes(rawGrade) ? rawGrade : 'C'
      const country = String(r.country || r['国家'] || '').trim() || null
      const contactName = String(r.contactName || r.name || r['联系人'] || email.split('@')[0] || 'Contact').trim()
      const notes = String(r.notes || r['备注'] || r['邮件摘要'] || '').trim() || null

      let customer = await db.customer.findFirst({
        where: { companyName },
      })

      if (!customer) {
        customer = await db.customer.create({
          data: {
            companyName,
            country,
            customerLevel,
            source: 'mail_import',
            status: 'active',
            tags: JSON.stringify(['邮件分级导入', `${customerLevel}级客户`]),
            notes,
            ownerId: auth.user.id,
          },
        })
        created++
      } else {
        await db.customer.update({
          where: { id: customer.id },
          data: {
            customerLevel,
            country: customer.country || country,
            notes: notes ? `${customer.notes ? `${customer.notes}\n` : ''}${notes}` : customer.notes,
          },
        })
        updated++
      }

      if (email) {
        const contactData = prepareEncryptedContact({
          customerId: customer.id,
          name: contactName,
          email,
          isDecisionMaker: customerLevel === 'A',
        })
        const existingContact = contactData.emailHash
          ? await db.contact.findFirst({
              where: { customerId: customer.id, emailHash: contactData.emailHash },
              select: { id: true },
            })
          : null

        if (!existingContact) {
          await db.contact.create({ data: contactData })
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: { total: rows.length, created, updated, skipped },
    })
  } catch (error) {
    console.error('Graded customer import error:', error)
    return NextResponse.json({ success: false, error: '分级邮件客户导入失败' }, { status: 500 })
  }
}
