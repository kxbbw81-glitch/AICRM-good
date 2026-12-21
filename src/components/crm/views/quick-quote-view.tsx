'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Calculator,
  Database,
  FileText,
  Info,
  Package,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { FILAMENT_CATALOG_SEED, type FilamentCatalogSeedItem } from '@/lib/filament-catalog-seed'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface QuoteLine {
  lineId: string
  sku: string
  nameZh: string
  nameEn: string
  category: string
  color: string
  colorOptions: string[]
  sizeSpec: string
  unit: string
  quantity: number
  /** 出厂成本（CNY）— 支持双击行内修改 */
  factoryCostCny: number
  /** 最终报给客户的单价（USD） */
  unitPriceUsd: number
  priceLocked: boolean
  packWeight: number
  packLength: number
  packWidth: number
  packHeight: number
  unitsPerCarton: number
  hsCode: string
  descriptionZh: string
}

interface CustomerOption {
  id: string
  companyName: string
  country?: string | null
}

function parseColorOptions(raw: string): string[] {
  const cleaned = raw
    .replace(/（.*?）|\(.*?\)/g, '')
    .split(/[\/、,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
  return cleaned.length > 0 ? cleaned : ['标准色']
}

function calcUsdPrice(costCny: number, fxRate: number, marginPct: number, taxMode: 'notax' | 'tax'): number {
  const safeFx = fxRate > 0 ? fxRate : 7
  const effectiveCny = taxMode === 'tax' ? costCny * 1.13 : costCny
  const costUsd = effectiveCny / safeFx
  const divisor = Math.max(0.1, 1 - marginPct / 100)
  return Number((costUsd / divisor).toFixed(2))
}

export function QuickQuoteView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [fxRate, setFxRate] = useState(7.0)
  const [targetMargin, setTargetMargin] = useState(28)
  const [taxMode, setTaxMode] = useState<'notax' | 'tax'>('notax')
  const [tradeTerm, setTradeTerm] = useState<'EXW' | 'FOB' | 'CIF' | 'DDP'>('FOB')
  const [customerId, setCustomerId] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<QuoteLine[]>([])
  const [editingCostId, setEditingCostId] = useState<string | null>(null)
  const [editingCostValue, setEditingCostValue] = useState('')
  const [tdsItem, setTdsItem] = useState<FilamentCatalogSeedItem | null>(null)
  const [seeding, setSeeding] = useState(false)
  const [saving, setSaving] = useState(false)

  const { data: customers = [] } = useQuery<CustomerOption[]>({
    queryKey: ['customers', 'quick-quote-select'],
    queryFn: async () => {
      const res = await fetch('/api/customers?limit=200')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
    staleTime: 60000,
  })

  const categories = useMemo(() => {
    const set = new Set(FILAMENT_CATALOG_SEED.map((i) => i.category))
    return Array.from(set)
  }, [])

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase()
    return FILAMENT_CATALOG_SEED.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (!q) return true
      return (
        item.sku.toLowerCase().includes(q) ||
        item.nameZh.toLowerCase().includes(q) ||
        item.nameEn.toLowerCase().includes(q) ||
        item.material.toLowerCase().includes(q)
      )
    })
  }, [search, categoryFilter])

  const addSkuToQuote = (item: FilamentCatalogSeedItem) => {
    const colorOptions = parseColorOptions(item.color)
    const unitPriceUsd = calcUsdPrice(item.costPrice, fxRate, targetMargin, taxMode)
    const newLine: QuoteLine = {
      lineId: `${item.sku}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sku: item.sku,
      nameZh: item.nameZh,
      nameEn: item.nameEn,
      category: item.category,
      color: colorOptions[0],
      colorOptions,
      sizeSpec: item.sizeSpec,
      unit: item.unit || 'spool',
      quantity: item.moq || 10,
      factoryCostCny: item.costPrice,
      unitPriceUsd,
      priceLocked: false,
      packWeight: item.packWeight || 1.3,
      packLength: item.packLength || 44,
      packWidth: item.packWidth || 44,
      packHeight: item.packHeight || 17,
      unitsPerCarton: item.unitsPerCarton || 10,
      hsCode: item.hsCode,
      descriptionZh: item.descriptionZh,
    }
    setLines((prev) => [...prev, newLine])
    toast.success(`已添加 ${item.sku} · ${item.nameZh}`)
  }

  const recalcUnlockedPrices = (nextFx: number, nextMargin: number, nextTax: 'notax' | 'tax') => {
    setLines((prev) =>
      prev.map((l) =>
        l.priceLocked
          ? l
          : { ...l, unitPriceUsd: calcUsdPrice(l.factoryCostCny, nextFx, nextMargin, nextTax) }
      )
    )
  }

  const startEditCost = (line: QuoteLine) => {
    setEditingCostId(line.lineId)
    setEditingCostValue(String(line.factoryCostCny))
  }

  const commitEditCost = (lineId: string) => {
    const val = Number(editingCostValue)
    if (Number.isFinite(val) && val > 0) {
      setLines((prev) =>
        prev.map((l) => {
          if (l.lineId !== lineId) return l
          return {
            ...l,
            factoryCostCny: val,
            unitPriceUsd: l.priceLocked ? l.unitPriceUsd : calcUsdPrice(val, fxRate, targetMargin, taxMode),
          }
        })
      )
      toast.success('已更新建议出厂成本并重算报价')
    }
    setEditingCostId(null)
  }

  const summary = useMemo(() => {
    let totalAmountUsd = 0
    let totalCostUsd = 0
    let totalCartons = 0
    let totalWeightKg = 0
    let totalCbm = 0

    for (const l of lines) {
      const effectiveCny = taxMode === 'tax' ? l.factoryCostCny * 1.13 : l.factoryCostCny
      const unitCostUsd = effectiveCny / (fxRate > 0 ? fxRate : 7)
      totalAmountUsd += l.unitPriceUsd * l.quantity
      totalCostUsd += unitCostUsd * l.quantity
      const cartons = Math.ceil(l.quantity / Math.max(1, l.unitsPerCarton))
      totalCartons += cartons
      totalWeightKg += l.packWeight * l.quantity
      const cbmPerCarton = (l.packLength * l.packWidth * l.packHeight) / 1_000_000
      totalCbm += cartons * cbmPerCarton
    }

    const profitUsd = totalAmountUsd - totalCostUsd
    const marginPct = totalAmountUsd > 0 ? (profitUsd / totalAmountUsd) * 100 : 0

    return {
      totalAmountUsd: Number(totalAmountUsd.toFixed(2)),
      totalCostUsd: Number(totalCostUsd.toFixed(2)),
      profitUsd: Number(profitUsd.toFixed(2)),
      marginPct: Number(marginPct.toFixed(1)),
      totalCartons,
      totalWeightKg: Number(totalWeightKg.toFixed(1)),
      totalCbm: Number(totalCbm.toFixed(3)),
    }
  }, [lines, fxRate, taxMode])

  const handleSeedCatalog = async () => {
    setSeeding(true)
    try {
      const res = await fetch('/api/products/seed-filament', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwrite: false }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '导入失败')
      toast.success(`91-SKU 耗材库同步完成：新增 ${json.data.created}，跳过已有 ${json.data.skipped}`)
      queryClient.invalidateQueries({ queryKey: ['products'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '同步失败')
    } finally {
      setSeeding(false)
    }
  }

  const handleSaveQuotation = async () => {
    if (!customerId) {
      toast.error('请先选择要报价的客户')
      return
    }
    if (lines.length === 0) {
      toast.error('请至少添加 1 个耗材 SKU')
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/quotations/quick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId,
          tradeTerm,
          currency: 'USD',
          exchangeRate: fxRate,
          marginThreshold: 15,
          notes: notes || `FX=${fxRate} · ${taxMode === 'tax' ? '含税' : '不含税'} · 总箱数 ${summary.totalCartons} CTNS · ${summary.totalWeightKg} kg · ${summary.totalCbm} CBM`,
          items: lines.map((l) => {
            const effectiveCny = taxMode === 'tax' ? l.factoryCostCny * 1.13 : l.factoryCostCny
            return {
              name: `${l.sku} ${l.nameEn}`,
              spec: `${l.sizeSpec} · Color: ${l.color} · HS: ${l.hsCode}`,
              quantity: l.quantity,
              unit: l.unit,
              unitPrice: l.unitPriceUsd,
              unitCost: Number((effectiveCny / (fxRate > 0 ? fxRate : 7)).toFixed(2)),
            }
          }),
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '保存失败')
      if (summary.marginPct < 15) {
        toast.warning(`报价单 ${json.data.quoteNo} 已创建，但毛利率 ${summary.marginPct}% 低于红线，已自动提交审批中心`)
      } else {
        toast.success(`报价单 ${json.data.quoteNo} 已保存（含 v1 版本快照）`)
      }
      queryClient.invalidateQueries({ queryKey: ['quotations'] })
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '保存报价失败')
    } finally {
      setSaving(false)
    }
  }

  const handlePrintPI = () => {
    if (lines.length === 0) {
      toast.error('请先添加报价明细')
      return
    }
    const customer = customers.find((c) => c.id === customerId)
    const rowsHtml = lines
      .map(
        (l, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${l.sku}</strong><br/><small>${l.nameEn}</small></td>
        <td>${l.sizeSpec}<br/><small>Color: ${l.color}</small></td>
        <td>${l.hsCode}</td>
        <td style="text-align:right">${l.quantity} ${l.unit}</td>
        <td style="text-align:right">$${l.unitPriceUsd.toFixed(2)}</td>
        <td style="text-align:right"><strong>$${(l.unitPriceUsd * l.quantity).toFixed(2)}</strong></td>
      </tr>`
      )
      .join('')

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>NexFab Proforma Invoice</title>
      <style>
        body{font-family:Arial,sans-serif;padding:32px;color:#111}
        h1{margin:0 0 4px;color:#0f4c81}
        table{width:100%;border-collapse:collapse;margin-top:20px;font-size:13px}
        th,td{border:1px solid #d1d5db;padding:8px;vertical-align:top}
        th{background:#f3f4f6;text-align:left}
        .meta{display:flex;justify-content:space-between;margin-top:16px;font-size:13px}
        .totals{margin-top:16px;text-align:right;font-size:14px}
      </style></head><body>
      <h1>NEXFAB 3D — PROFORMA INVOICE / QUOTATION</h1>
      <div class="meta">
        <div><strong>Buyer:</strong> ${customer ? customer.companyName : 'Valued Customer'}<br/><strong>Trade Term:</strong> ${tradeTerm} (USD)</div>
        <div><strong>Date:</strong> ${new Date().toISOString().slice(0, 10)}<br/><strong>Packing:</strong> ${summary.totalCartons} CTNS · ${summary.totalWeightKg} kg · ${summary.totalCbm} CBM</div>
      </div>
      <table>
        <thead><tr><th>#</th><th>SKU / Product</th><th>Spec & Color</th><th>HS Code</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="totals">
        <p><strong>TOTAL (${tradeTerm} USD): $${summary.totalAmountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></p>
      </div>
      <script>window.print()</script>
    </body></html>`
    const w = window.open('', '_blank')
    if (w) {
      w.document.write(html)
      w.document.close()
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Calculator className="h-5 w-5 text-amber-600" />
            NexFab 3D 耗材快速报价工作台（91-SKU 标准库）
          </h2>
          <p className="text-xs text-muted-foreground">
            支持颜色级联、FX=7 汇率核算、双击修改建议出厂成本（CNY）、TDS 参数速查、自动触发低毛利审批与 PI 导出
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleSeedCatalog} disabled={seeding}>
            <Database className="h-4 w-4 mr-1" />
            {seeding ? '同步中…' : '同步 91-SKU 到产品库'}
          </Button>
          <Button variant="outline" size="sm" onClick={handlePrintPI} disabled={lines.length === 0}>
            <Printer className="h-4 w-4 mr-1" /> 导出 / 打印 PI
          </Button>
          <Button size="sm" onClick={handleSaveQuotation} disabled={saving || lines.length === 0}>
            <FileText className="h-4 w-4 mr-1" />
            {saving ? '保存中…' : '保存为正式报价单'}
          </Button>
        </div>
      </div>

      {/* Pricing Rules Bar */}
      <Card>
        <CardContent className="p-4 grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
          <div className="col-span-2">
            <label className="text-xs text-muted-foreground block mb-1">报价客户</label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="选择客户…" />
              </SelectTrigger>
              <SelectContent>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.companyName} {c.country ? `(${c.country})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1">贸易条款</label>
            <Select value={tradeTerm} onValueChange={(v) => setTradeTerm(v as 'EXW' | 'FOB' | 'CIF' | 'DDP')}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="EXW">EXW</SelectItem>
                <SelectItem value="FOB">FOB</SelectItem>
                <SelectItem value="CIF">CIF</SelectItem>
                <SelectItem value="DDP">DDP</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1">汇率 (CNY/USD)</label>
            <Input
              type="number"
              step="0.05"
              className="h-9"
              value={fxRate}
              onChange={(e) => {
                const v = Number(e.target.value) || 7
                setFxRate(v)
                recalcUnlockedPrices(v, targetMargin, taxMode)
              }}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1">目标毛利率 (%)</label>
            <Input
              type="number"
              step="1"
              className="h-9"
              value={targetMargin}
              onChange={(e) => {
                const v = Number(e.target.value) || 28
                setTargetMargin(v)
                recalcUnlockedPrices(fxRate, v, taxMode)
              }}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1">税制模式</label>
            <Select
              value={taxMode}
              onValueChange={(v) => {
                const next = v as 'notax' | 'tax'
                setTaxMode(next)
                recalcUnlockedPrices(fxRate, targetMargin, next)
              }}
            >
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="notax">不含税出厂价</SelectItem>
                <SelectItem value="tax">含 13% 增值税</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: 91-SKU Catalog Picker */}
        <Card className="lg:col-span-4 flex flex-col max-h-[680px]">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span className="flex items-center gap-1.5"><Package className="h-4 w-4" /> 耗材目录 ({filteredCatalog.length})</span>
            </CardTitle>
            <div className="space-y-2 pt-1">
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input
                  placeholder="搜 SKU / 材质 / 名称…"
                  className="h-8 pl-8 text-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分类 ({FILAMENT_CATALOG_SEED.length})</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-2 overflow-y-auto space-y-1.5 flex-1">
            {filteredCatalog.map((item) => (
              <div
                key={item.sku}
                className="p-2.5 rounded-md border hover:border-amber-400 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">{item.sku}</span>
                      <Badge variant="outline" className="text-[10px] px-1 py-0">{item.category}</Badge>
                    </div>
                    <p className="text-xs font-medium truncate mt-0.5">{item.nameZh}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      成本 ¥{item.costPrice} · 参考 ${item.price} · MOQ {item.moq}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="查看 TDS 参数" onClick={() => setTdsItem(item)}>
                      <Info className="h-3.5 w-3.5 text-sky-600" />
                    </Button>
                    <Button variant="secondary" size="icon" className="h-7 w-7" title="加入报价单" onClick={() => addSkuToQuote(item)}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Right: Active Quote Table & Summary */}
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center justify-between">
                <span>报价产品明细清单（双击「建议出厂成本」可直接修改）</span>
                <span className="text-xs font-normal text-muted-foreground">共 {lines.length} 行</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[170px]">SKU / 型号</TableHead>
                    <TableHead className="w-[120px]">颜色级联</TableHead>
                    <TableHead className="w-[80px] text-right">数量</TableHead>
                    <TableHead className="w-[115px] text-right">建议出厂成本(¥)</TableHead>
                    <TableHead className="w-[100px] text-right">报单价($)</TableHead>
                    <TableHead className="w-[100px] text-right">小计($)</TableHead>
                    <TableHead className="w-[45px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-12 text-sm text-muted-foreground">
                        从左侧 91-SKU 耗材库点击「+」添加产品，即可实时核算美元报价与装箱体积
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => (
                      <TableRow key={line.lineId}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold">{line.sku}</div>
                          <div className="text-xs text-muted-foreground truncate max-w-[160px]">{line.nameZh}</div>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={line.color}
                            onValueChange={(v) =>
                              setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, color: v } : l)))
                            }
                          >
                            <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {line.colorOptions.map((c) => (
                                <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min={1}
                            className="h-7 w-16 text-right text-xs ml-auto"
                            value={line.quantity}
                            onChange={(e) => {
                              const q = Math.max(1, Number(e.target.value) || 1)
                              setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, quantity: q } : l)))
                            }}
                          />
                        </TableCell>
                        <TableCell
                          className="text-right cursor-pointer select-none"
                          title="双击修改出厂成本（CNY）"
                          onDoubleClick={() => startEditCost(line)}
                        >
                          {editingCostId === line.lineId ? (
                            <Input
                              autoFocus
                              type="number"
                              step="0.5"
                              className="h-7 w-20 text-right text-xs ml-auto border-amber-500"
                              value={editingCostValue}
                              onChange={(e) => setEditingCostValue(e.target.value)}
                              onBlur={() => commitEditCost(line.lineId)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitEditCost(line.lineId)
                                if (e.key === 'Escape') setEditingCostId(null)
                              }}
                            />
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-mono text-xs border border-dashed border-amber-300">
                              ¥{line.factoryCostCny}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            step="0.05"
                            className="h-7 w-20 text-right text-xs ml-auto font-mono"
                            value={line.unitPriceUsd}
                            onChange={(e) => {
                              const p = Number(e.target.value) || 0
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.lineId === line.lineId ? { ...l, unitPriceUsd: p, priceLocked: true } : l
                                )
                              )
                            }}
                          />
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-semibold">
                          ${(line.unitPriceUsd * line.quantity).toFixed(2)}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                            onClick={() => setLines((prev) => prev.filter((l) => l.lineId !== line.lineId))}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Totals & Packing Card */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-3">
                <div className="text-xs text-muted-foreground">报价总额 ({tradeTerm} USD)</div>
                <div className="text-xl font-bold font-mono mt-1">${summary.totalAmountUsd.toLocaleString()}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-xs text-muted-foreground">预估毛利 / 毛利率</div>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="text-xl font-bold font-mono">${summary.profitUsd.toLocaleString()}</span>
                  <Badge
                    className={
                      summary.marginPct < 15
                        ? 'bg-rose-100 text-rose-700'
                        : summary.marginPct < 22
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-emerald-100 text-emerald-700'
                    }
                  >
                    {summary.marginPct}%
                  </Badge>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-xs text-muted-foreground">预估总箱数 / 毛重</div>
                <div className="text-lg font-semibold font-mono mt-1">
                  {summary.totalCartons} 箱 · {summary.totalWeightKg} kg
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-xs text-muted-foreground">预估总体积</div>
                <div className="text-lg font-semibold font-mono mt-1">{summary.totalCbm} CBM</div>
              </CardContent>
            </Card>
          </div>

          {lines.length > 0 && summary.marginPct < 15 && (
            <div className="flex items-center gap-2 rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>当前整单毛利率 ({summary.marginPct}%) 低于风控红线 15%，保存为正式报价单时将自动进入「审批中心」等待主管审批。</span>
            </div>
          )}

          <Input
            placeholder="报价单备注（可选：交期、付款方式 T/T 30% deposit、有效天数等）"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>

      {/* TDS Modal */}
      <Dialog open={Boolean(tdsItem)} onOpenChange={(o) => !o && setTdsItem(null)}>
        <DialogContent className="max-w-xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">
              TDS 技术参数 · {tdsItem?.sku} ({tdsItem?.nameZh})
            </DialogTitle>
          </DialogHeader>
          {tdsItem && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 p-3 rounded bg-muted/50">
                <div><strong>英文型号：</strong>{tdsItem.nameEn}</div>
                <div><strong>材质 / 规格：</strong>{tdsItem.material} · {tdsItem.sizeSpec}</div>
                <div><strong>HS 编码：</strong>{tdsItem.hsCode}</div>
                <div><strong>认证：</strong>{tdsItem.certifications}</div>
                <div><strong>装箱规格：</strong>{tdsItem.unitsPerCarton} 卷/箱 ({tdsItem.packLength}×{tdsItem.packWidth}×{tdsItem.packHeight} cm)</div>
                <div><strong>单卷毛重：</strong>{tdsItem.packWeight} kg (净重 {tdsItem.netWeight} kg)</div>
              </div>
              <div>
                <div className="font-semibold mb-1">可选颜色</div>
                <p className="text-muted-foreground">{tdsItem.color}</p>
              </div>
              <div>
                <div className="font-semibold mb-1">TDS 参数与核心卖点</div>
                <pre className="whitespace-pre-wrap font-sans bg-muted/30 p-3 rounded border leading-relaxed">
                  {tdsItem.descriptionZh}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
