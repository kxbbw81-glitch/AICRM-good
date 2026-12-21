'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Building2, Plus, Search, Trash2 } from 'lucide-react'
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

interface PeerRow {
  id: string
  code: string
  company: string
  country: string
  category: string
  relationType: string
  contact: string
  phone: string
  email: string
  wechat: string
  priceRange: string
  strengths: string
  remark: string
}

const RELATION_LABEL: Record<string, { label: string; cls: string }> = {
  competitor: { label: '竞争对手', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  partner: { label: '调货/协作同行', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  trader: { label: '外贸贸易商', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
}

export function PeerManagementView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [relationFilter, setRelationFilter] = useState('all')
  const [openAdd, setOpenAdd] = useState(false)
  const [saving, setSaving] = useState(false)

  const [company, setCompany] = useState('')
  const [country, setCountry] = useState('China')
  const [category, setCategory] = useState('PLA / PETG / 工程耗材')
  const [relationType, setRelationType] = useState('competitor')
  const [contact, setContact] = useState('')
  const [wechat, setWechat] = useState('')
  const [priceRange, setPriceRange] = useState('')
  const [remark, setRemark] = useState('')

  const { data: peers = [], isLoading } = useQuery<PeerRow[]>({
    queryKey: ['peers', search, relationFilter],
    queryFn: async () => {
      const qs = new URLSearchParams()
      if (search) qs.set('search', search)
      if (relationFilter !== 'all') qs.set('relationType', relationFilter)
      const res = await fetch(`/api/peers?${qs.toString()}`)
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleCreate = async () => {
    if (!company.trim()) {
      toast.error('请填写同行公司名称')
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/peers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company, country, category, relationType, contact, wechat, priceRange, remark }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '创建失败')
      toast.success(`已登记同行：${company}`)
      setOpenAdd(false)
      setCompany('')
      setContact('')
      setWechat('')
      setPriceRange('')
      setRemark('')
      queryClient.invalidateQueries({ queryKey: ['peers'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/peers?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    const json = await res.json()
    if (json.success) {
      toast.success('已删除同行记录')
      queryClient.invalidateQueries({ queryKey: ['peers'] })
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Building2 className="h-5 w-5 text-teal-600" />
            同行管理（竞品 / 调货同行 / 贸易商）
          </h2>
          <p className="text-xs text-muted-foreground">
            独立沉淀行业竞争对手、可调货工厂与外贸同行信息，避免与终端客户混淆，方便比价与应急调货
          </p>
        </div>
        <Button size="sm" onClick={() => setOpenAdd(true)}>
          <Plus className="h-4 w-4 mr-1" /> 新增同行
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input placeholder="搜索同行公司 / 品类 / 联系人…" className="h-9 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={relationFilter} onValueChange={setRelationFilter}>
          <SelectTrigger className="h-9 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部关系类型</SelectItem>
            <SelectItem value="competitor">竞争对手</SelectItem>
            <SelectItem value="partner">调货/协作同行</SelectItem>
            <SelectItem value="trader">外贸贸易商</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>同行公司</TableHead>
                <TableHead>关系类型</TableHead>
                <TableHead>主营品类</TableHead>
                <TableHead>联系人 / 微信</TableHead>
                <TableHead>价格带 / 备注</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
              ) : peers.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">暂无同行记录，点击右上角「新增同行」登记</TableCell></TableRow>
              ) : (
                peers.map((p) => {
                  const meta = RELATION_LABEL[p.relationType] || RELATION_LABEL.competitor
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.code}</TableCell>
                      <TableCell className="text-xs font-medium">{p.company}<div className="text-[11px] text-muted-foreground">{p.country}</div></TableCell>
                      <TableCell><Badge variant="outline" className={meta.cls}>{meta.label}</Badge></TableCell>
                      <TableCell className="text-xs">{p.category || '-'}</TableCell>
                      <TableCell className="text-xs">{p.contact || '-'}<div className="text-[11px] text-muted-foreground">{p.wechat || p.phone || p.email || '-'}</div></TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">{p.priceRange ? `${p.priceRange} · ` : ''}{p.remark || '-'}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => handleDelete(p.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle className="text-base">新增同行档案</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-muted-foreground block mb-1">同行公司名称 *</label><Input className="h-9" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
              <div>
                <label className="text-muted-foreground block mb-1">关系类型</label>
                <Select value={relationType} onValueChange={setRelationType}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="competitor">竞争对手</SelectItem>
                    <SelectItem value="partner">调货/协作同行</SelectItem>
                    <SelectItem value="trader">外贸贸易商</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-muted-foreground block mb-1">所在国家/地区</label><Input className="h-9" value={country} onChange={(e) => setCountry(e.target.value)} /></div>
              <div><label className="text-muted-foreground block mb-1">主营耗材品类</label><Input className="h-9" value={category} onChange={(e) => setCategory(e.target.value)} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-muted-foreground block mb-1">联系人</label><Input className="h-9" value={contact} onChange={(e) => setContact(e.target.value)} /></div>
              <div><label className="text-muted-foreground block mb-1">微信 / WhatsApp / 电话</label><Input className="h-9" value={wechat} onChange={(e) => setWechat(e.target.value)} /></div>
            </div>
            <div><label className="text-muted-foreground block mb-1">参考价格带</label><Input className="h-9" value={priceRange} onChange={(e) => setPriceRange(e.target.value)} placeholder="如 PLA+ FOB $7.2~$7.8" /></div>
            <div><label className="text-muted-foreground block mb-1">优势 / 备注</label><Input className="h-9" value={remark} onChange={(e) => setRemark(e.target.value)} /></div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setOpenAdd(false)}>取消</Button>
              <Button size="sm" onClick={handleCreate} disabled={saving}>{saving ? '保存中…' : '保存同行'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
