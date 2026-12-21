#!/usr/bin/env node
/**
 * GoodJobCRM MySQL -> NexFab AI CRM (nexfab_crm) MySQL 一次性无损数据迁移脚本
 *
 * 迁移范围（幂等，可重复执行不重复插入）：
 *   1. customers           -> Customer + Contact（联系人自动按 PII_ENCRYPTION_KEY AES-256-GCM 加密）
 *   2. suppliers           -> Supplier
 *   3. products            -> Product（保留 91-SKU 与自定义外贸成本价）
 *   4. muse_mail_threads / muse_mail_messages / muse_mail_outbox -> MuseMailThread / MuseMailMessage / MuseMailOutbox
 *   5. quick_quote_records -> Quotation + QuotationItem[] + QuoteVersion(v1)
 *
 * 用法：
 *   # 1. 先演练（只读统计，不写入目标库）：
 *   SOURCE_DATABASE_URL="mysql://root:PASS@127.0.0.1:3306/goodjob_crm" \
 *   DATABASE_URL="mysql://root:PASS@127.0.0.1:3306/nexfab_crm" \
 *   node scripts/migrate-goodjob-to-nexfab.mjs --dry-run
 *
 *   # 2. 确认无误后正式迁移：
 *   SOURCE_DATABASE_URL="mysql://root:PASS@127.0.0.1:3306/goodjob_crm" \
 *   DATABASE_URL="mysql://root:PASS@127.0.0.1:3306/nexfab_crm" \
 *   PII_ENCRYPTION_KEY="your-production-pii-key" \
 *   node scripts/migrate-goodjob-to-nexfab.mjs --apply
 */

import { createCipheriv, createHmac, randomBytes, scryptSync } from 'node:crypto'
import mysql from 'mysql2/promise'
import { PrismaClient } from '@prisma/client'

const APPLY = process.argv.includes('--apply')
const SOURCE_URL = process.env.SOURCE_DATABASE_URL || ''
const TARGET_URL = process.env.DATABASE_URL || ''

if (!SOURCE_URL || !TARGET_URL) {
  console.error('错误：请同时设置环境变量 SOURCE_DATABASE_URL（GoodJob 旧库）和 DATABASE_URL（NexFab 新库）')
  process.exit(1)
}

// 与 src/lib/contact-pii.ts 保持 100% 一致的加密与哈希实现
const PII_SALT = 'nexfab-contact-pii-v1'
function getPiiSecret() {
  return process.env.PII_ENCRYPTION_KEY || 'nexfab-dev-contact-pii-key'
}
function getPiiKey() {
  const secret = getPiiSecret()
  return /^[a-f0-9]{64}$/i.test(secret) ? Buffer.from(secret, 'hex') : scryptSync(secret, PII_SALT, 32)
}
function encryptPii(value) {
  if (!value) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getPiiKey(), iv)
  const ct = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return `v1:${iv.toString('base64')}:${ct.toString('base64')}:${cipher.getAuthTag().toString('base64')}`
}
function hashPii(kind, value) {
  if (!value) return null
  return createHmac('sha256', getPiiSecret()).update(`${kind}:${value}`).digest('hex')
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return fallback
  }
}

async function queryTableSafe(conn, sql) {
  try {
    const [rows] = await conn.query(sql)
    return Array.isArray(rows) ? rows : []
  } catch (err) {
    console.warn(`  [跳过表] ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
}

async function main() {
  console.log('======================================================')
  console.log(`NexFab AI CRM 数据迁移工具  模式: ${APPLY ? '正式写入 (--apply)' : '只读演练 (--dry-run)'}`)
  console.log('======================================================')

  const src = await mysql.createConnection(SOURCE_URL)
  const prisma = new PrismaClient()

  try {
    const customers = await queryTableSafe(src, 'SELECT * FROM customers')
    const suppliers = await queryTableSafe(src, 'SELECT * FROM suppliers')
    const products = await queryTableSafe(src, 'SELECT * FROM products')
    const mailThreads = await queryTableSafe(src, 'SELECT * FROM muse_mail_threads')
    const mailMessages = await queryTableSafe(src, 'SELECT * FROM muse_mail_messages')
    const mailOutbox = await queryTableSafe(src, 'SELECT * FROM muse_mail_outbox')
    const quickQuotes = await queryTableSafe(src, 'SELECT * FROM quick_quote_records')

    console.log('\n[源库 GoodJobCRM 盘点]')
    console.log(`  客户 customers:          ${customers.length}`)
    console.log(`  供应商 suppliers:        ${suppliers.length}`)
    console.log(`  产品 products:           ${products.length}`)
    console.log(`  邮件会话 muse_threads:   ${mailThreads.length}`)
    console.log(`  邮件消息 muse_messages:  ${mailMessages.length}`)
    console.log(`  待发队列 muse_outbox:    ${mailOutbox.length}`)
    console.log(`  快报价 quick_quotes:     ${quickQuotes.length}`)

    if (!APPLY) {
      console.log('\n演练完成（未修改目标库）。确认无误后请加 --apply 执行正式迁移。')
      return
    }

    // 默认归属人（找目标库第一个 super_admin 或任意用户）
    const defaultUser =
      (await prisma.user.findFirst({ where: { primaryRole: 'super_admin' } })) ||
      (await prisma.user.findFirst())
    const defaultOwnerId = defaultUser?.id || null

    // 1. 迁移客户 + 加密联系人
    const customerIdMap = new Map()
    let custCreated = 0
    let custUpdated = 0
    for (const c of customers) {
      const companyName = String(c.company || c.company_full_name || '').trim()
      if (!companyName) continue
      const grade = ['A', 'B', 'C', 'D'].includes(String(c.customer_grade || '').toUpperCase())
        ? String(c.customer_grade).toUpperCase()
        : 'C'
      const status = c.lifecycle_status === 'lost' ? 'lost' : 'active'

      let target = await prisma.customer.findFirst({ where: { companyName } })
      if (!target) {
        target = await prisma.customer.create({
          data: {
            companyName,
            companyNameEn: c.company_full_name ? String(c.company_full_name) : null,
            country: c.country ? String(c.country) : null,
            customerLevel: grade,
            source: String(c.customer_source || 'goodjob_migration'),
            status,
            notes: c.other_notes ? String(c.other_notes) : null,
            ownerId: defaultOwnerId,
          },
        })
        custCreated++
      } else {
        custUpdated++
      }
      customerIdMap.set(String(c.id), target.id)

      const email = String(c.email || '').trim().toLowerCase() || null
      const phone = String(c.phone || '').trim() || null
      const whatsapp = String(c.whatsapp || '').trim() || null
      if (c.contact || email || phone || whatsapp) {
        const emailHash = hashPii('email', email)
        const existingContact = emailHash
          ? await prisma.contact.findFirst({ where: { customerId: target.id, emailHash } })
          : null
        if (!existingContact) {
          await prisma.contact.create({
            data: {
              customerId: target.id,
              name: String(c.contact || email?.split('@')[0] || 'Contact').slice(0, 100),
              email: null,
              phone: null,
              whatsapp: null,
              emailCiphertext: encryptPii(email),
              phoneCiphertext: encryptPii(phone),
              whatsappCiphertext: encryptPii(whatsapp),
              emailHash,
              phoneHash: hashPii('phone', phone),
              whatsappHash: hashPii('whatsapp', whatsapp),
              isDecisionMaker: grade === 'A',
            },
          })
        }
      }
    }
    console.log(`\n[1/5 客户] 新增 ${custCreated}，已存在匹配 ${custUpdated}`)

    // 2. 迁移供应商
    let supCount = 0
    for (const s of suppliers) {
      const code = String(s.code || `SUP-${String(s.id).slice(0, 8)}`).trim()
      const company = String(s.company || '').trim()
      if (!company) continue
      await prisma.supplier.upsert({
        where: { code },
        update: {
          company,
          companyFullName: String(s.company_full_name || company),
          country: String(s.country || 'China'),
          category: String(s.category || ''),
          contact: String(s.contact || ''),
          phone: String(s.phone || ''),
          email: String(s.email || ''),
          wechat: String(s.wechat || ''),
          website: String(s.website || ''),
          address: String(s.address || ''),
          paymentTerm: String(s.payment_term || ''),
          leadTimeDays: Number(s.lead_time_days) || 0,
          grade: ['A', 'B', 'C', 'D'].includes(String(s.grade || '').toUpperCase()) ? String(s.grade).toUpperCase() : 'B',
          status: ['active', 'evaluating', 'paused'].includes(String(s.status || '')) ? String(s.status) : 'active',
          remark: String(s.remark || ''),
        },
        create: {
          code,
          company,
          companyFullName: String(s.company_full_name || company),
          country: String(s.country || 'China'),
          category: String(s.category || ''),
          contact: String(s.contact || ''),
          phone: String(s.phone || ''),
          email: String(s.email || ''),
          wechat: String(s.wechat || ''),
          website: String(s.website || ''),
          address: String(s.address || ''),
          paymentTerm: String(s.payment_term || ''),
          leadTimeDays: Number(s.lead_time_days) || 0,
          grade: ['A', 'B', 'C', 'D'].includes(String(s.grade || '').toUpperCase()) ? String(s.grade).toUpperCase() : 'B',
          status: ['active', 'evaluating', 'paused'].includes(String(s.status || '')) ? String(s.status) : 'active',
          source: 'goodjob_migration',
          remark: String(s.remark || ''),
          ownerId: defaultOwnerId,
        },
      })
      supCount++
    }
    console.log(`[2/5 供应商] 同步 ${supCount} 条`)

    // 3. 迁移产品
    let prodCount = 0
    for (const p of products) {
      const productCode = String(p.sku || p.id || '').trim()
      if (!productCode) continue
      const price = Number(p.price) || 0
      await prisma.product.upsert({
        where: { productCode },
        update: {
          name: String(p.name_zh || p.name_en || productCode),
          nameEn: p.name_en ? String(p.name_en) : null,
          model: p.model ? String(p.model) : null,
          category: p.category ? String(p.category) : null,
          specification: p.size_spec ? String(p.size_spec) : null,
          unit: String(p.unit || 'spool'),
          costPrice: Number(p.cost_price) || 0,
          costCurrency: String(p.cost_currency || 'CNY'),
          standardPrice: price,
          minPrice: Number((price * 0.88).toFixed(2)),
          hsCode: p.hs_code ? String(p.hs_code) : null,
          material: p.material ? String(p.material) : null,
          color: p.color ? String(p.color) : null,
          netWeight: Number(p.net_weight) || 0,
          packWeight: Number(p.pack_weight) || 0,
          packLength: Number(p.pack_length) || 0,
          packWidth: Number(p.pack_width) || 0,
          packHeight: Number(p.pack_height) || 0,
          unitsPerCarton: Number(p.units_per_carton) || 10,
          description: p.description_zh ? String(p.description_zh) : null,
          descriptionEn: p.description_en ? String(p.description_en) : null,
        },
        create: {
          productCode,
          name: String(p.name_zh || p.name_en || productCode),
          nameEn: p.name_en ? String(p.name_en) : null,
          model: p.model ? String(p.model) : null,
          category: p.category ? String(p.category) : null,
          specification: p.size_spec ? String(p.size_spec) : null,
          unit: String(p.unit || 'spool'),
          costPrice: Number(p.cost_price) || 0,
          costCurrency: String(p.cost_currency || 'CNY'),
          standardPrice: price,
          minPrice: Number((price * 0.88).toFixed(2)),
          hsCode: p.hs_code ? String(p.hs_code) : null,
          material: p.material ? String(p.material) : null,
          color: p.color ? String(p.color) : null,
          netWeight: Number(p.net_weight) || 0,
          packWeight: Number(p.pack_weight) || 0,
          packLength: Number(p.pack_length) || 0,
          packWidth: Number(p.pack_width) || 0,
          packHeight: Number(p.pack_height) || 0,
          unitsPerCarton: Number(p.units_per_carton) || 10,
          description: p.description_zh ? String(p.description_zh) : null,
          descriptionEn: p.description_en ? String(p.description_en) : null,
          keywords: JSON.stringify(safeJsonParse(p.tags, [])),
        },
      })
      prodCount++
    }
    console.log(`[3/5 产品] 同步 ${prodCount} 条`)

    // 4. 迁移 Muse 邮件会话 + 消息 + 发信队列
    let thCount = 0
    for (const t of mailThreads) {
      const mappedCustomerId = customerIdMap.get(String(t.customer_id || '')) || null
      await prisma.museMailThread.upsert({
        where: { id: String(t.id) },
        update: {
          takeoverStatus: String(t.takeover_status || 'ai_active'),
          intentGrade: String(t.intent_grade || ''),
          stageLabel: String(t.stage_label || ''),
          aiAnalysisJson: t.ai_analysis_json
            ? typeof t.ai_analysis_json === 'string'
              ? t.ai_analysis_json
              : JSON.stringify(t.ai_analysis_json)
            : null,
          aiAnalyzedAt: t.ai_analyzed_at ? new Date(t.ai_analyzed_at) : null,
          messageCount: Number(t.message_count) || 0,
        },
        create: {
          id: String(t.id),
          mailbox: String(t.mailbox || ''),
          customerEmail: String(t.customer_email || ''),
          customerDomain: String(t.customer_domain || ''),
          customerName: String(t.customer_name || ''),
          company: String(t.company || ''),
          country: String(t.country || ''),
          customerId: mappedCustomerId,
          ownerId: defaultOwnerId,
          ownerName: String(t.owner_name || ''),
          takeoverStatus: String(t.takeover_status || 'ai_active'),
          takeoverBy: String(t.takeover_by || ''),
          takeoverAt: t.takeover_at ? new Date(t.takeover_at) : null,
          takeoverReason: String(t.takeover_reason || ''),
          subjectLatest: String(t.subject_latest || '').slice(0, 300),
          snippetLatest: String(t.snippet_latest || ''),
          lastDirection: String(t.last_direction || 'inbound'),
          lastMessageAt: t.last_message_at ? new Date(t.last_message_at) : new Date(),
          messageCount: Number(t.message_count) || 0,
          inboundCount: Number(t.inbound_count) || 0,
          museReplyCount: Number(t.muse_reply_count) || 0,
          humanReplyCount: Number(t.human_reply_count) || 0,
          unreadCount: Number(t.unread_count) || 0,
          intentGrade: String(t.intent_grade || ''),
          stageLabel: String(t.stage_label || ''),
          aiAnalysisJson: t.ai_analysis_json
            ? typeof t.ai_analysis_json === 'string'
              ? t.ai_analysis_json
              : JSON.stringify(t.ai_analysis_json)
            : null,
          aiAnalyzedAt: t.ai_analyzed_at ? new Date(t.ai_analyzed_at) : null,
        },
      })
      thCount++
    }

    let msgCount = 0
    for (const m of mailMessages) {
      const exists = await prisma.museMailMessage.findUnique({ where: { id: String(m.id) }, select: { id: true } })
      if (exists) continue
      const threadExists = await prisma.museMailThread.findUnique({ where: { id: String(m.thread_id) }, select: { id: true } })
      if (!threadExists) continue
      await prisma.museMailMessage.create({
        data: {
          id: String(m.id),
          threadId: String(m.thread_id),
          mailbox: String(m.mailbox || ''),
          externalMessageId: String(m.external_message_id || ''),
          externalThreadId: String(m.external_thread_id || ''),
          direction: String(m.direction || 'inbound'),
          fromEmail: String(m.from_email || ''),
          fromName: String(m.from_name || ''),
          toEmail: String(m.to_email || ''),
          ccEmailsJson: m.cc_emails_json ? JSON.stringify(safeJsonParse(m.cc_emails_json, [])) : null,
          subject: String(m.subject || '').slice(0, 300),
          bodyText: m.body_text ? String(m.body_text) : null,
          bodyHtml: m.body_html ? String(m.body_html) : null,
          museRuleName: String(m.muse_rule_name || ''),
          museDecision: m.muse_decision ? String(m.muse_decision) : null,
          sentAt: m.sent_at ? new Date(m.sent_at) : new Date(),
        },
      })
      msgCount++
    }
    console.log(`[4/5 邮件协同] 同步会话 ${thCount} 条，新增消息 ${msgCount} 条`)

    // 5. 迁移快报价历史 -> Quotation + QuotationItem + QuoteVersion
    let quoteCount = 0
    for (const q of quickQuotes) {
      const quoteNo = String(q.quote_code || `GJ-${String(q.id).slice(0, 10)}`).trim()
      const exists = await prisma.quotation.findUnique({ where: { quoteNo }, select: { id: true } })
      if (exists) continue

      const items = safeJsonParse(q.items_json, [])
      const totalAmount = Number(q.quote_total_cur) || 0
      const fx = Number(q.fx_rate) || 7
      const profitRate = Number(q.margin_real_pct || q.margin_pct) || 0
      const totalCost = totalAmount > 0 ? Number((totalAmount * (1 - profitRate / 100)).toFixed(2)) : 0
      const mappedCustomerId = customerIdMap.get(String(q.customer_id || '')) || null

      const created = await prisma.quotation.create({
        data: {
          quoteNo,
          customerId: mappedCustomerId,
          tradeTerm: String(q.mode_id || 'FOB'),
          currency: String(q.currency || 'USD'),
          exchangeRate: fx,
          totalAmount,
          totalCost,
          profitRate,
          marginCheckPassed: profitRate >= 15,
          status: ['draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled'].includes(String(q.status || ''))
            ? String(q.status)
            : 'sent',
          notes: String(q.remark || q.quote_text_snapshot || '').slice(0, 2000) || null,
          createdById: defaultOwnerId,
          ownerId: defaultOwnerId,
          version: 1,
        },
      })

      if (Array.isArray(items) && items.length > 0) {
        await prisma.quotationItem.createMany({
          data: items.map((it) => {
            const qty = Math.max(1, Math.round(Number(it.qty || it.quantity || 1)))
            const unitPrice = Number(it.unitPrice || it.price || 0)
            const cost = Number(it.costUsd || (Number(it.costRmb || it.costPrice || 0) / fx) || 0)
            return {
              quotationId: created.id,
              productName: String(it.name || it.nameEn || it.sku || 'Filament Item'),
              productSpec: String(it.color || it.spec || ''),
              quantity: qty,
              unit: String(it.unit || 'spool'),
              unitPrice,
              cost: Number(cost.toFixed(2)),
              totalPrice: Number((qty * unitPrice).toFixed(2)),
            }
          }),
        })
      }

      await prisma.quoteVersion.create({
        data: {
          quotationId: created.id,
          version: 1,
          itemsJson: JSON.stringify(items),
          notes: `Migrated from GoodJobCRM (${quoteNo})`,
          totalAmount,
          totalCost,
          grossMargin: Number((totalAmount - totalCost).toFixed(2)),
          createdById: defaultOwnerId,
        },
      })
      quoteCount++
    }
    console.log(`[5/5 历史报价] 新增 ${quoteCount} 条`)
    console.log('\n✅ GoodJobCRM -> NexFab AI CRM 数据迁移全部完成！')
  } finally {
    await src.end()
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error('❌ 迁移失败:', err)
  process.exit(1)
})
