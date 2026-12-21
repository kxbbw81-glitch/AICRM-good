'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FileCheck2, FileText, Plus, Printer, Search, Trash2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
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

interface TradeDocRow {
  id: string
  docNo: string
  docType: 'PI' | 'CI' | 'PL' | 'SC'
  status: string
  customerName: string
  tradeTerm: string
  currency: string
  paymentTerm: string
  portOfLoading: string
  portOfDest: string
  totalAmount: number
  totalCartons: number
  totalGrossKg: number
  totalNetKg: number
  totalCbm: number
  itemsJson: string
  notes: string | null
  createdAt: string
}

interface SimpleQuote {
  id: string
  quoteNo: string
  totalAmount: number
  customer?: { companyName: string } | null
}

interface SimpleOrder {
  id: string
  orderNo: string
  totalAmount: number
  customer?: { companyName: string } | null
}

const DOC_TYPE_LABELS: Record<string, string> = {
  PI: 'PI 形式发票',
  CI: 'CI 商业发票',
  PL: 'PL 装箱单',
  SC: 'SC 外贸合同',
}

const DOC_FULL_TITLE: Record<string, string> = {
  PI: 'PROFORMA INVOICE',
  CI: 'COMMERCIAL INVOICE',
  PL: 'PACKING LIST',
  SC: 'SALES CONTRACT',
}

const STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  issued: '已签发',
  signed: '客户已签',
  archived: '已归档',
}

export function TradeDocumentsView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [docTypeFilter, setDocTypeFilter] = useState('all')
  const [openCreate, setOpenCreate] = useState(false)
  const [creating, setCreating] = useState(false)

  // Form state
  const [docType, setDocType] = useState<'PI' | 'CI' | 'PL' | 'SC'>('PI')
  const [sourceMode, setSourceMode] = useState<'quotation' | 'order' | 'manual'>('quotation')
  const [quotationId, setQuotationId] = useState('')
  const [orderId, setOrderId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [portOfLoading, setPortOfLoading] = useState('Shenzhen / Ningbo, China')
  const [portOfDest, setPortOfDest] = useState('')
  const [paymentTerm, setPaymentTerm] = useState('T/T 30% deposit, 70% before shipment')

  const { data: docs = [], isLoading } = useQuery<TradeDocRow[]>({
    queryKey: ['trade-documents', docTypeFilter, search],
    queryFn: async () => {
      const qs = new URLSearchParams()
      if (docTypeFilter !== 'all') qs.set('docType', docTypeFilter)
      if (search) qs.set('search', search)
      const res = await fetch(`/api/trade-documents?${qs.toString()}`)
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const { data: quotes = [] } = useQuery<SimpleQuote[]>({
    queryKey: ['quotations', 'doc-source'],
    queryFn: async () => {
      const res = await fetch('/api/quotations?limit=100')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const { data: orders = [] } = useQuery<SimpleOrder[]>({
    queryKey: ['orders', 'doc-source'],
    queryFn: async () => {
      const res = await fetch('/api/orders?limit=100')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleCreate = async () => {
    setCreating(true)
    try {
      const res = await fetch('/api/trade-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType,
          quotationId: sourceMode === 'quotation' ? quotationId : undefined,
          orderId: sourceMode === 'order' ? orderId : undefined,
          customerName: sourceMode === 'manual' ? customerName : undefined,
          portOfLoading,
          portOfDest,
          paymentTerm,
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '生成失败')
      toast.success(`已生成 ${DOC_TYPE_LABELS[docType]}：${json.data.docNo}`)
      setOpenCreate(false)
      queryClient.invalidateQueries({ queryKey: ['trade-documents'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '生成单证失败')
    } finally {
      setCreating(false)
    }
  }

  const handleUpdateStatus = async (id: string, status: string) => {
    const res = await fetch(`/api/trade-documents/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success('单证状态已更新')
      queryClient.invalidateQueries({ queryKey: ['trade-documents'] })
    }
  }

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/trade-documents/${id}`, { method: 'DELETE' })
    const json = await res.json()
    if (json.success) {
      toast.success('单证已删除')
      queryClient.invalidateQueries({ queryKey: ['trade-documents'] })
    }
  }

  const handlePrint = (doc: TradeDocRow) => {
    const items: Array<Record<string, unknown>> = (() => {
      try {
        return JSON.parse(doc.itemsJson || '[]')
      } catch {
        return []
      }
    })()

    const isPL = doc.docType === 'PL'
    const thead = isPL
      ? '<tr><th>#</th><th>Product / Spec</th><th>Qty</th><th>Cartons</th><th>N.W.(kg)</th><th>G.W.(kg)</th><th>CBM</th></tr>'
      : '<tr><th>#</th><th>Description of Goods</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr>'

    const tbody =
      items.length === 0
        ? `<tr><td colspan="${isPL ? 7 : 5}" style="text-align:center;color:#666">No line items attached</td></tr>`
        : items
            .map((it, idx) =>
              isPL
                ? `<tr>
                    <td>${idx + 1}</td>
                    <td><strong>${String(it.productName || '')}</strong><br/><small>${String(it.spec || '')}</small></td>
                    <td style="text-align:right">${Number(it.quantity || 0)} ${String(it.unit || 'spool')}</td>
                    <td style="text-align:right">${Number(it.cartons || 0)}</td>
                    <td style="text-align:right">${Number(it.netKg || 0).toFixed(2)}</td>
                    <td style="text-align:right">${Number(it.grossKg || 0).toFixed(2)}</td>
                    <td style="text-align:right">${Number(it.cbm || 0).toFixed(3)}</td>
                  </tr>`
                : `<tr>
                    <td>${idx + 1}</td>
                    <td><strong>${String(it.productName || '')}</strong><br/><small>${String(it.spec || '')}</small></td>
                    <td style="text-align:right">${Number(it.quantity || 0)} ${String(it.unit || 'spool')}</td>
                    <td style="text-align:right">${doc.currency} ${Number(it.unitPrice || 0).toFixed(2)}</td>
                    <td style="text-align:right"><strong>${doc.currency} ${Number(it.totalPrice || 0).toFixed(2)}</strong></td>
                  </tr>`
            )
            .join('')

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${doc.docNo}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:36px;color:#111;max-width:900px;margin:0 auto}
        .hdr{border-bottom:2px solid #0f4c81;padding-bottom:12px;display:flex;justify-content:space-between;align-items:flex-end}
        .hdr h1{margin:0;color:#0f4c81;font-size:22px}
        .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0;font-size:13px}
        .box{border:1px solid #d1d5db;padding:10px;border-radius:4px}
        table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px}
        th,td{border:1px solid #d1d5db;padding:8px;vertical-align:top}
        th{background:#f3f4f6;text-align:left}
        .tot{margin-top:16px;text-align:right;font-size:14px}
        .sig{margin-top:48px;display:flex;justify-content:space-between;font-size:13px}
      </style></head><body>
      <div class="hdr">
        <div><h1>NEXFAB 3D CO., LTD.</h1><div style="font-size:12px;color:#555">3D Printing Filament & Export Supply Chain</div></div>
        <div style="text-align:right"><div style="font-size:18px;font-weight:bold">${DOC_FULL_TITLE[doc.docType] || doc.docType}</div><div style="font-size:12px">No.: ${doc.docNo} · Date: ${doc.createdAt.slice(0, 10)}</div></div>
      </div>
      <div class="grid">
        <div class="box"><strong>BUYER / CONSIGNEE:</strong><br/>${doc.customerName}</div>
        <div class="box"><strong>TERMS & ROUTING:</strong><br/>Trade Term: ${doc.tradeTerm} (${doc.currency})<br/>Payment: ${doc.paymentTerm}<br/>POL: ${doc.portOfLoading} → POD: ${doc.portOfDest || 'TBD'}</div>
      </div>
      <table><thead>${thead}</thead><tbody>${tbody}</tbody></table>
      <div class="tot">
        ${isPL
          ? `<strong>TOTAL: ${doc.totalCartons} CTNS · N.W. ${doc.totalNetKg} KG · G.W. ${doc.totalGrossKg} KG · ${doc.totalCbm} CBM</strong>`
          : `<strong>TOTAL AMOUNT (${doc.tradeTerm} ${doc.currency}): ${doc.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>`}
      </div>
      <div class="sig"><div>Authorized Signature (Seller): ___________________</div><div>Confirmed By (Buyer): ___________________</div></div>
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-amber-600" />
            外贸单证中心（PI / CI / PL / SC）
          </h2>
          <p className="text-xs text-muted-foreground">
            直接从报价单或订单一键生成形式发票（PI）、商业发票（CI）、装箱单（PL）、外贸合同（SC）并打印/导出 PDF
          </p>
        </div>
        <Button size="sm" onClick={() => setOpenCreate(true)}>
          <Plus className="h-4 w-4 mr-1" /> 生成外贸单证
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input placeholder="搜索单证号 / 客户 / 目的港…" className="h-9 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={docTypeFilter} onValueChange={setDocTypeFilter}>
          <SelectTrigger className="h-9 w-[160px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部单证类型</SelectItem>
            <SelectItem value="PI">PI 形式发票</SelectItem>
            <SelectItem value="CI">CI 商业发票</SelectItem>
            <SelectItem value="PL">PL 装箱单</SelectItem>
            <SelectItem value="SC">SC 外贸合同</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>单证编号</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>买方客户</TableHead>
                <TableHead>贸易条款 / 金额</TableHead>
                <TableHead>装箱汇总</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
              ) : docs.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">暂无外贸单证，点击右上角「生成外贸单证」从报价或订单一键创建</TableCell></TableRow>
              ) : (
                docs.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell className="font-mono text-xs font-semibold">{doc.docNo}</TableCell>
                    <TableCell><Badge variant="outline">{DOC_TYPE_LABELS[doc.docType] || doc.docType}</Badge></TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium">{doc.customerName}</div>
                      <div className="text-[11px] text-muted-foreground">{doc.portOfLoading} → {doc.portOfDest || 'TBD'}</div>
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {doc.tradeTerm} · {doc.currency} {doc.totalAmount.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {doc.totalCartons} 箱 · {doc.totalGrossKg} kg · {doc.totalCbm} CBM
                    </TableCell>
                    <TableCell>
                      <Select value={doc.status} onValueChange={(v) => handleUpdateStatus(doc.id, v)}>
                        <SelectTrigger className="h-7 w-[95px] text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(STATUS_LABELS).map(([k, v]) => (
                            <SelectItem key={k} value={k} className="text-xs">{v}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handlePrint(doc)}>
                          <Printer className="h-3.5 w-3.5 mr-1" /> 打印 / PDF
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => handleDelete(doc.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={openCreate} onOpenChange={setOpenCreate}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <FileText className="h-4 w-4 text-amber-600" /> 一键生成外贸单证
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">单证类型</label>
                <Select value={docType} onValueChange={(v) => setDocType(v as 'PI' | 'CI' | 'PL' | 'SC')}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PI">PI 形式发票</SelectItem>
                    <SelectItem value="CI">CI 商业发票</SelectItem>
                    <SelectItem value="PL">PL 装箱单</SelectItem>
                    <SelectItem value="SC">SC 外贸合同</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">数据来源</label>
                <Select value={sourceMode} onValueChange={(v) => setSourceMode(v as 'quotation' | 'order' | 'manual')}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quotation">从既有报价单生成</SelectItem>
                    <SelectItem value="order">从既有订单生成</SelectItem>
                    <SelectItem value="manual">手工新建空白单证</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {sourceMode === 'quotation' && (
              <div>
                <label className="text-muted-foreground block mb-1">选择报价单</label>
                <Select value={quotationId} onValueChange={setQuotationId}>
                  <SelectTrigger className="h-9"><SelectValue placeholder="请选择报价单…" /></SelectTrigger>
                  <SelectContent>
                    {quotes.map((q) => (
                      <SelectItem key={q.id} value={q.id}>
                        {q.quoteNo} · {q.customer?.companyName || '客户'} (${q.totalAmount})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {sourceMode === 'order' && (
              <div>
                <label className="text-muted-foreground block mb-1">选择合同订单</label>
                <Select value={orderId} onValueChange={setOrderId}>
                  <SelectTrigger className="h-9"><SelectValue placeholder="请选择订单…" /></SelectTrigger>
                  <SelectContent>
                    {orders.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.orderNo} · {o.customer?.companyName || '客户'} (${o.totalAmount})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {sourceMode === 'manual' && (
              <div>
                <label className="text-muted-foreground block mb-1">买方公司名称</label>
                <Input className="h-9" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="例如：EuroPrint 3D GmbH" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">起运港 (POL)</label>
                <Input className="h-9" value={portOfLoading} onChange={(e) => setPortOfLoading(e.target.value)} />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">目的港 (POD)</label>
                <Input className="h-9" value={portOfDest} onChange={(e) => setPortOfDest(e.target.value)} placeholder="如 Hamburg, Germany" />
              </div>
            </div>

            <div>
              <label className="text-muted-foreground block mb-1">付款条款</label>
              <Input className="h-9" value={paymentTerm} onChange={(e) => setPaymentTerm(e.target.value)} />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setOpenCreate(false)}>取消</Button>
              <Button size="sm" onClick={handleCreate} disabled={creating}>
                {creating ? '生成中…' : '确认生成单证'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
