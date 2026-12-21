import crypto from 'node:crypto'
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

const roles = [
  { email: 'admin@nexfab.test', name: '超级管理员', primaryRole: 'super_admin', department: '总经办', dataScope: 'super' },
  { email: 'exec@nexfab.test', name: '管理层', primaryRole: 'management', department: '总经办', dataScope: 'global' },
  { email: 'manager@nexfab.test', name: '销售经理', primaryRole: 'sales_manager', department: '销售部', dataScope: 'global' },
  { email: 'sales@nexfab.test', name: '销售专员', primaryRole: 'sales', department: '销售部', dataScope: 'personal' },
  { email: 'finance@nexfab.test', name: '财务人员', primaryRole: 'finance', department: '财务部', dataScope: 'global' },
]

try {
  for (const r of roles) {
    const existing = await db.user.findUnique({ where: { email: r.email } })
    if (!existing) {
      await db.user.create({
        data: { ...r, passwordHash: hashPassword('admin') },
      })
    } else if (!existing.passwordHash) {
      await db.user.update({
        where: { id: existing.id },
        data: { passwordHash: hashPassword('admin') },
      })
    }
  }
  console.log('  默认 5 角色账号已就绪（已写入 scrypt 密码哈希，点击登录页角色卡片即可一键进入）。')
} finally {
  await db.$disconnect()
}
