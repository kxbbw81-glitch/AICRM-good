'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle2, GitMerge, RefreshCw, ShieldCheck } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

interface CustomerItem {
  id: string
  companyName: string
  country: string | null
  website: string | null
  customerLevel: string
  owner?: { name: string } | null
  _count: { contacts: number; inquiries: number; quotations: number; orders: number }
}

interface DuplicateGroup {
  reason: string
  key: string
  items: CustomerItem[]
}

export function CustomerDedupeView() {
  const queryClient = useQueryClient()

  const { data: resp, isLoading, refetch } = useQuery({
    queryKey: ['customer-dedupe'],
    queryFn: async () => {
      const res = await fetch('/api/customers/dedupe')
      return res.json()
    },
  })

  const groups: DuplicateGroup[] = resp?.data || []

  const handleMerge = async (keepId: string, allItems: CustomerItem[]) => {
    const mergeIds = allItems.map((i) => i.id).filter((id) => id !== keepId)
    const res = await fetch('/api/customers/dedupe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keepId, mergeIds }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success(`已合并 ${json.mergedCount} 条重复档案，所有联系人/询盘/报价/订单已无损迁移`)
      refetch()
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    } else {
      toast.error(json.error || '合并失败')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <GitMerge className="h-5 w-5 text-purple-600" />
            客户查重与防撞单合并
          </h2>
          <p className="text-xs text-muted-foreground">
            自动扫描公司名高度相似或官网域名相同的重复客户档案，支持一键选定主档案并无损合并关联业务记录
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <RefreshCw className="h-4 w-4 mr-1" /> 重新扫描
        </Button>
      </div>

      {isLoading ? (
        <Card><CardContent className="py-12 text-center text-xs text-muted-foreground">正在扫描客户库…</CardContent></Card>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-2">
            <ShieldCheck className="h-10 w-10 text-emerald-500 mx-auto" />
            <p className="text-sm font-medium">未发现重复客户档案</p>
            <p className="text-xs text-muted-foreground">当前客户库公司名与域名均保持唯一，无撞单风险</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {groups.map((g, idx) => (
            <Card key={idx}>
              <CardHeader className="py-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Badge variant="destructive">{g.reason}</Badge>
                  <span>{g.key}</span>
                  <span className="text-xs font-normal text-muted-foreground">({g.items.length} 条疑似重复)</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {g.items.map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded border text-xs">
                    <div>
                      <div className="font-semibold flex items-center gap-2">
                        <span>{item.companyName}</span>
                        <Badge variant="outline">{item.customerLevel}级</Badge>
                        {item.owner?.name && <span className="text-muted-foreground font-normal">负责人：{item.owner.name}</span>}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {item.country || '未知国家'} · {item.website || '无官网'} · 联系人 {item._count.contacts} · 询盘 {item._count.inquiries} · 报价 {item._count.quotations} · 订单 {item._count.orders}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleMerge(item.id, g.items)}>
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" /> 保留此条并合并其余
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
