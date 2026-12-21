'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Box, ExternalLink, Plus, Search, Ship, Trash2, Truck } from 'lucide-react'
import { FILAMENT_CATALOG_SEED } from '@/lib/filament-catalog-seed'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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

interface ShipmentRow {
  id: string
  shipmentNo: string
  customerName: string
  carrier: string
  trackingNo: string
  blNo: string
  containerType: string
  originPort: string
  destPort: string
  status: string
  etd: string | null
  eta: string | null
  totalCartons: number
  totalWeightKg: number
  totalCbm: number
  freightCost: number
  currency: string
}

interface ContainerLine {
  id: string
  sku: string
  nameZh: string
  cartons: number
  unitsPerCarton: number
  lengthCm: number
  widthCm: number
  heightCm: number
  cartonGrossKg: number
}

const CONTAINERS = {
  '20GP': { label: '20GP 标准小柜', maxCbm: 28, maxKg: 21700 },
  '40GP': { label: '40GP 标准平柜', maxCbm: 58, maxKg: 26500 },
  '40HQ': { label: '40HQ 高柜（3D耗材常用）', maxCbm: 68, maxKg: 26500 },
  LCL: { label: 'LCL 散货拼箱', maxCbm: 15, maxKg: 10000 },
} as const

const SHIPMENT_STATUS: Record<string, string> = {
  booked: '已订舱',
  picked_up: '已提货',
  customs_cleared: '已报关放行',
  in_transit: '运输中',
  arrived: '已到港',
  delivered: '已签收',
}

export function LogisticsView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [openCreate, setOpenCreate] = useState(false)
  const [saving, setSaving] = useState(false)

  // Shipment form
  const [customerName, setCustomerName] = useState('')
  const [carrier, setCarrier] = useState('DHL')
  const [trackingNo, setTrackingNo] = useState('')
  const [blNo, setBlNo] = useState('')
  const [containerType, setContainerType] = useState('Express')
  const [destPort, setDestPort] = useState('')
  const [totalCartons, setTotalCartons] = useState('10')
  const [totalWeightKg, setTotalWeightKg] = useState('131')
  const [totalCbm, setTotalCbm] = useState('0.33')
  const [freightCost, setFreightCost] = useState('0')

  // Container Load Calculator state
  const [calcContainer, setCalcContainer] = useState<keyof typeof CONTAINERS>('40HQ')
  const [selectedSku, setSelectedSku] = useState(FILAMENT_CATALOG_SEED[0]?.sku || '')
  const [calcCartons, setCalcCartons] = useState('100')
  const [calcLines, setCalcLines] = useState<ContainerLine[]>([])

  const { data: shipments = [], isLoading } = useQuery<ShipmentRow[]>({
    queryKey: ['shipments', statusFilter, search],
    queryFn: async () => {
      const qs = new URLSearchParams()
      if (statusFilter !== 'all') qs.set('status', statusFilter)
      if (search) qs.set('search', search)
      const res = await fetch(`/api/shipments?${qs.toString()}`)
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleCreateShipment = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/shipments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          carrier,
          trackingNo,
          blNo,
          containerType,
          destPort,
          totalCartons: Number(totalCartons) || 0,
          totalWeightKg: Number(totalWeightKg) || 0,
          totalCbm: Number(totalCbm) || 0,
          freightCost: Number(freightCost) || 0,
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '创建失败')
      toast.success(`已创建物流记录：${json.data.shipmentNo}`)
      setOpenCreate(false)
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '创建失败')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (id: string, status: string) => {
    const res = await fetch(`/api/shipments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success('物流节点已更新')
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
    }
  }

  const handleAddCalcLine = () => {
    const skuItem = FILAMENT_CATALOG_SEED.find((i) => i.sku === selectedSku)
    if (!skuItem) return
    const cartons = Math.max(1, Number(calcCartons) || 1)
    setCalcLines((prev) => [
      ...prev,
      {
        id: `${skuItem.sku}_${Date.now()}`,
        sku: skuItem.sku,
        nameZh: skuItem.nameZh,
        cartons,
        unitsPerCarton: skuItem.unitsPerCarton || 10,
        lengthCm: skuItem.packLength || 44,
        widthCm: skuItem.packWidth || 44,
        heightCm: skuItem.packHeight || 17,
        cartonGrossKg: Number(((skuItem.packWeight || 1.31) * (skuItem.unitsPerCarton || 10)).toFixed(2)),
      },
    ])
  }

  const calcStats = useMemo(() => {
    const spec = CONTAINERS[calcContainer]
    let totalSpools = 0
    let cartonsSum = 0
    let cbmSum = 0
    let kgSum = 0
    for (const l of calcLines) {
      totalSpools += l.cartons * l.unitsPerCarton
      cartonsSum += l.cartons
      const cbmOne = (l.lengthCm * l.widthCm * l.heightCm) / 1_000_000
      cbmSum += l.cartons * cbmOne
      kgSum += l.cartons * l.cartonGrossKg
    }
    const volPct = Math.min(100, Number(((cbmSum / spec.maxCbm) * 100).toFixed(1)))
    const wtPct = Math.min(100, Number(((kgSum / spec.maxKg) * 100).toFixed(1)))
    return {
      spec,
      totalSpools,
      cartonsSum,
      cbmSum: Number(cbmSum.toFixed(3)),
      kgSum: Number(kgSum.toFixed(1)),
      volPct,
      wtPct,
      overVol: cbmSum > spec.maxCbm,
      overWt: kgSum > spec.maxKg,
    }
  }, [calcLines, calcContainer])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Truck className="h-5 w-5 text-amber-600" />
            国际物流跟踪 & 3D 耗材装柜计算器
          </h2>
          <p className="text-xs text-muted-foreground">
            海运/空运/国际快递运单全链路追踪 + 20GP / 40GP / 40HQ 耗材装柜体积与载重自动测算
          </p>
        </div>
        <Button size="sm" onClick={() => setOpenCreate(true)}>
          <Plus className="h-4 w-4 mr-1" /> 新建发货记录
        </Button>
      </div>

      <Tabs defaultValue="tracking">
        <TabsList>
          <TabsTrigger value="tracking" className="text-xs">
            <Ship className="h-3.5 w-3.5 mr-1" /> 物流运单跟踪 ({shipments.length})
          </TabsTrigger>
          <TabsTrigger value="container" className="text-xs">
            <Box className="h-3.5 w-3.5 mr-1" /> 3D 耗材装柜计算器
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Shipment Tracking */}
        <TabsContent value="tracking" className="space-y-3 mt-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input placeholder="搜发货单号 / 运单号 / 提单号 / 客户…" className="h-9 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部物流状态</SelectItem>
                {Object.entries(SHIPMENT_STATUS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>发货单号</TableHead>
                    <TableHead>客户 / 目的港</TableHead>
                    <TableHead>承运商 / 运单号</TableHead>
                    <TableHead>柜型 / 货量</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="text-right">外部追踪</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
                  ) : shipments.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-10 text-xs text-muted-foreground">暂无物流记录，点击「新建发货记录」添加运单或海运提单</TableCell></TableRow>
                  ) : (
                    shipments.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs font-semibold">{s.shipmentNo}</TableCell>
                        <TableCell className="text-xs">
                          <div className="font-medium">{s.customerName || '-'}</div>
                          <div className="text-[11px] text-muted-foreground">{s.originPort} → {s.destPort || 'TBD'}</div>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline" className="mr-1">{s.carrier}</Badge>
                          <span className="font-mono">{s.trackingNo || s.blNo || '-'}</span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {s.containerType} · {s.totalCartons}箱 · {s.totalWeightKg}kg · {s.totalCbm}CBM
                        </TableCell>
                        <TableCell>
                          <Select value={s.status} onValueChange={(v) => handleStatusChange(s.id, v)}>
                            <SelectTrigger className="h-7 w-[110px] text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.entries(SHIPMENT_STATUS).map(([k, v]) => (
                                <SelectItem key={k} value={k} className="text-xs">{v}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-right">
                          {s.trackingNo && (
                            <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                              <a
                                href={`https://t.17track.net/en#nums=${encodeURIComponent(s.trackingNo)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink className="h-3 w-3 mr-1" /> 17TRACK
                              </a>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: 3D Filament Container Load Calculator */}
        <TabsContent value="container" className="space-y-4 mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">选择柜型并添加 91-SKU 耗材外箱</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="text-xs text-muted-foreground block mb-1">柜型规格</label>
                <Select value={calcContainer} onValueChange={(v) => setCalcContainer(v as keyof typeof CONTAINERS)}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(CONTAINERS).map(([k, v]) => (
                      <SelectItem key={k} value={k} className="text-xs">{v.label} ({v.maxCbm} CBM)</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-5">
                <label className="text-xs text-muted-foreground block mb-1">3D 耗材 SKU</label>
                <Select value={selectedSku} onValueChange={setSelectedSku}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FILAMENT_CATALOG_SEED.map((item) => (
                      <SelectItem key={item.sku} value={item.sku} className="text-xs">
                        {item.sku} · {item.nameZh} ({item.packLength}×{item.packWidth}×{item.packHeight}cm / {item.unitsPerCarton}卷)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-muted-foreground block mb-1">装柜箱数 (CTNS)</label>
                <Input type="number" min={1} className="h-9 text-xs" value={calcCartons} onChange={(e) => setCalcCartons(e.target.value)} />
              </div>
              <div className="md:col-span-2">
                <Button size="sm" className="w-full h-9" onClick={handleAddCalcLine}>
                  <Plus className="h-4 w-4 mr-1" /> 加入装柜
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Utilization Bars */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">容积利用率 ({calcStats.spec.label})</span>
                  <span className={`font-mono font-bold ${calcStats.overVol ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {calcStats.cbmSum} / {calcStats.spec.maxCbm} CBM ({calcStats.volPct}%)
                  </span>
                </div>
                <div className="h-3 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full transition-all ${calcStats.overVol ? 'bg-rose-500' : 'bg-sky-500'}`}
                    style={{ width: `${calcStats.volPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-muted-foreground">
                  总计：{calcStats.cartonsSum} 箱 · {calcStats.totalSpools.toLocaleString()} 卷/瓶
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">载重利用率</span>
                  <span className={`font-mono font-bold ${calcStats.overWt ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {calcStats.kgSum.toLocaleString()} / {calcStats.spec.maxKg.toLocaleString()} kg ({calcStats.wtPct}%)
                  </span>
                </div>
                <div className="h-3 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full transition-all ${calcStats.overWt ? 'bg-rose-500' : 'bg-amber-500'}`}
                    style={{ width: `${calcStats.wtPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {calcStats.overVol || calcStats.overWt ? '⚠️ 已超出该柜型上限，建议换大柜或拆柜' : '✅ 在安全装柜容量与限重范围内'}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU / 耗材</TableHead>
                    <TableHead>箱规 (cm)</TableHead>
                    <TableHead className="text-right">箱数</TableHead>
                    <TableHead className="text-right">总卷数</TableHead>
                    <TableHead className="text-right">总毛重 (kg)</TableHead>
                    <TableHead className="text-right">总体积 (CBM)</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {calcLines.length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-muted-foreground">请从上方选择 SKU 与箱数加入装柜测算</TableCell></TableRow>
                  ) : (
                    calcLines.map((l) => {
                      const cbm = Number(((l.lengthCm * l.widthCm * l.heightCm) / 1_000_000 * l.cartons).toFixed(3))
                      return (
                        <TableRow key={l.id}>
                          <TableCell className="text-xs font-medium">{l.sku} · {l.nameZh}</TableCell>
                          <TableCell className="font-mono text-xs">{l.lengthCm}×{l.widthCm}×{l.heightCm}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{l.cartons}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{l.cartons * l.unitsPerCarton}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{(l.cartons * l.cartonGrossKg).toFixed(1)}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{cbm}</TableCell>
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-rose-600" onClick={() => setCalcLines((p) => p.filter((x) => x.id !== l.id))}>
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
        </TabsContent>
      </Tabs>

      {/* Create Shipment Dialog */}
      <Dialog open={openCreate} onOpenChange={setOpenCreate}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">新建国际发货 / 订舱记录</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">收货客户</label>
                <Input className="h-9" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="客户公司名" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">承运方式 / 承运商</label>
                <Select value={carrier} onValueChange={setCarrier}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DHL">DHL Express</SelectItem>
                    <SelectItem value="FedEx">FedEx</SelectItem>
                    <SelectItem value="UPS">UPS</SelectItem>
                    <SelectItem value="Sea FCL">海运整柜 FCL</SelectItem>
                    <SelectItem value="Sea LCL">海运拼箱 LCL</SelectItem>
                    <SelectItem value="Air">国际空运</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">快递单号 / Tracking No.</label>
                <Input className="h-9" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">海运提单号 (B/L No.)</label>
                <Input className="h-9" value={blNo} onChange={(e) => setBlNo(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">柜型 / 运输类型</label>
                <Input className="h-9" value={containerType} onChange={(e) => setContainerType(e.target.value)} placeholder="40HQ / 20GP / Express" />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">目的港 / 目的地</label>
                <Input className="h-9" value={destPort} onChange={(e) => setDestPort(e.target.value)} placeholder="Hamburg / Los Angeles" />
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <div><label className="text-muted-foreground block mb-1">总箱数</label><Input type="number" className="h-9" value={totalCartons} onChange={(e) => setTotalCartons(e.target.value)} /></div>
              <div><label className="text-muted-foreground block mb-1">毛重(kg)</label><Input type="number" className="h-9" value={totalWeightKg} onChange={(e) => setTotalWeightKg(e.target.value)} /></div>
              <div><label className="text-muted-foreground block mb-1">体积(CBM)</label><Input type="number" step="0.01" className="h-9" value={totalCbm} onChange={(e) => setTotalCbm(e.target.value)} /></div>
              <div><label className="text-muted-foreground block mb-1">运费($)</label><Input type="number" className="h-9" value={freightCost} onChange={(e) => setFreightCost(e.target.value)} /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setOpenCreate(false)}>取消</Button>
              <Button size="sm" onClick={handleCreateShipment} disabled={saving}>{saving ? '保存中…' : '确认创建'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
