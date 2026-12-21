'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Factory, FileSpreadsheet, Mail, Search, Upload } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface SupplierRow {
  id: string
  code: string
  company: string
  companyFullName: string
  country: string
  category: string
  contact: string
  phone: string
  email: string
  wechat: string
  paymentTerm: string
  leadTimeDays: number
  grade: string
  status: string
}

function parseCsvText(csvText: string): Record<string, string>[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return []

  const splitLine = (line: string) => {
    const out: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    out.push(cur.trim())
    return out
  }

  const headers = splitLine(lines[0])
  return lines.slice(1).map((line) => {
    const cols = splitLine(line)
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? ''
    })
    return obj
  })
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function SupplierImportView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [importingSuppliers, setImportingSuppliers] = useState(false)
  const [importingCustomers, setImportingCustomers] = useState(false)

  const { data: suppliers = [], isLoading } = useQuery<SupplierRow[]>({
    queryKey: ['suppliers', search],
    queryFn: async () => {
      const qs = search ? `?search=${encodeURIComponent(search)}` : ''
      const res = await fetch(`/api/suppliers${qs}`)
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleDownloadSupplierTemplate = () => {
    const tpl = [
      '供应商编码,供应商简称,法定全称,国家/地区,供应品类,联系人,电话,邮箱,微信/WhatsApp,结算方式,交期(天),等级,状态,备注',
      'SUP-0001,华南高分子,深圳市华南高分子材料有限公司,China,PLA/PETG母粒,王经理,13800138000,sales@example.com,wx_wang,月结30天,7,A,active,核心原料厂',
    ].join('\n')
    downloadCsv('NexFab_供应商批量导入模板.csv', tpl)
  }

  const handleDownloadCustomerTemplate = () => {
    const tpl = [
      '公司名称,联系人,邮箱,国家,意向等级,邮件摘要',
      'EuroPrint 3D GmbH,Lukas Weber,lukas@europrint3d.de,Germany,A,询价 PLA+ 1000kg 与 PETG 试样',
      'Nordic Maker AB,Anna Lind,anna@nordicmaker.se,Sweden,B,询问 TPU 95A 与 ABS 交期',
    ].join('\n')
    downloadCsv('NexFab_邮件客户分级导入模板.csv', tpl)
  }

  const handleSupplierFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportingSuppliers(true)
    try {
      const text = await file.text()
      const rows = parseCsvText(text)
      if (rows.length === 0) throw new Error('未解析到有效数据行，请使用 UTF-8 CSV 模板')
      const res = await fetch('/api/suppliers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '导入失败')
      toast.success(`供应商导入完成：新增 ${json.data.created}，更新 ${json.data.updated}，跳过 ${json.data.skipped}`)
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '导入失败')
    } finally {
      setImportingSuppliers(false)
      e.target.value = ''
    }
  }

  const handleGradedCustomerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportingCustomers(true)
    try {
      const text = await file.text()
      const rows = parseCsvText(text)
      if (rows.length === 0) throw new Error('未解析到有效客户行，请使用 UTF-8 CSV 模板')
      const res = await fetch('/api/customers/import-graded', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '导入失败')
      toast.success(`邮件客户分级导入完成：新增 ${json.data.created}，更新 ${json.data.updated}（联系人已 PII 加密）`)
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '导入失败')
    } finally {
      setImportingCustomers(false)
      e.target.value = ''
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Factory className="h-5 w-5 text-amber-600" />
          供应商库与批量导入中心
        </h2>
        <p className="text-xs text-muted-foreground">
          公司共享供应链资产管理（支持 CSV/Excel 模板批量导入）+ 邮件客户 A/B/C/D 分级批量导入（自动去重与 PII 加密）
        </p>
      </div>

      <Tabs defaultValue="suppliers">
        <TabsList>
          <TabsTrigger value="suppliers" className="text-xs">
            <Factory className="h-3.5 w-3.5 mr-1" /> 供应商库 ({suppliers.length})
          </TabsTrigger>
          <TabsTrigger value="mail-customers" className="text-xs">
            <Mail className="h-3.5 w-3.5 mr-1" /> 邮件客户分级导入
          </TabsTrigger>
        </TabsList>

        <TabsContent value="suppliers" className="space-y-4 mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-72">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input
                placeholder="搜编码 / 供应商名称 / 品类…"
                className="h-9 pl-8 text-xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleDownloadSupplierTemplate}>
                <Download className="h-4 w-4 mr-1" /> 下载供应商模板 (CSV)
              </Button>
              <label>
                <Button size="sm" asChild disabled={importingSuppliers}>
                  <span className="cursor-pointer">
                    <Upload className="h-4 w-4 mr-1" />
                    {importingSuppliers ? '导入中…' : '批量导入供应商'}
                  </span>
                </Button>
                <input type="file" accept=".csv,.txt" className="hidden" onChange={handleSupplierFileUpload} />
              </label>
            </div>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>编码</TableHead>
                    <TableHead>供应商名称</TableHead>
                    <TableHead>供应品类</TableHead>
                    <TableHead>联系人 / 电话</TableHead>
                    <TableHead>结算 / 交期</TableHead>
                    <TableHead>等级</TableHead>
                    <TableHead>状态</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
                  ) : suppliers.length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">暂无供应商记录，可下载模板后一键批量导入</TableCell></TableRow>
                  ) : (
                    suppliers.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs">{s.code}</TableCell>
                        <TableCell>
                          <div className="text-xs font-medium">{s.company}</div>
                          <div className="text-[11px] text-muted-foreground">{s.companyFullName}</div>
                        </TableCell>
                        <TableCell className="text-xs">{s.category || '-'}</TableCell>
                        <TableCell className="text-xs">
                          <div>{s.contact || '-'}</div>
                          <div className="text-[11px] text-muted-foreground">{s.phone || s.wechat || s.email || '-'}</div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {s.paymentTerm || '-'} {s.leadTimeDays > 0 ? `· ${s.leadTimeDays}天` : ''}
                        </TableCell>
                        <TableCell><Badge variant="outline">{s.grade}级</Badge></TableCell>
                        <TableCell>
                          <Badge variant={s.status === 'active' ? 'default' : 'secondary'} className="text-[10px]">
                            {s.status === 'active' ? '合作中' : s.status === 'evaluating' ? '评估中' : '暂停'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mail-customers" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                邮件客户 A / B / C / D 分级批量导入
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <p className="text-muted-foreground leading-relaxed">
                将 Hostinger / Muse 导出的意向客户表格（含公司名、联系人、邮箱、国家、A/B/C/D 意向等级、邮件摘要）保存为 UTF-8 CSV 后一键导入。系统将自动按公司名去重更新、自动标记决策者（A 级客户），并对邮箱执行 AES-256-GCM 静态加密与检索哈希。
              </p>
              <div className="flex items-center gap-3">
                <Button variant="outline" size="sm" onClick={handleDownloadCustomerTemplate}>
                  <Download className="h-4 w-4 mr-1" /> 下载分级客户模板 (CSV)
                </Button>
                <label>
                  <Button size="sm" asChild disabled={importingCustomers}>
                    <span className="cursor-pointer">
                      <Upload className="h-4 w-4 mr-1" />
                      {importingCustomers ? '导入中…' : '上传 CSV 批量导入客户'}
                    </span>
                  </Button>
                  <input type="file" accept=".csv,.txt" className="hidden" onChange={handleGradedCustomerUpload} />
                </label>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
