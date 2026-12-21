'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Copy, ExternalLink, Eye, Link2, Plus, Trash2 } from 'lucide-react'
import { FILAMENT_CATALOG_SEED } from '@/lib/filament-catalog-seed'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'

interface BundleRow {
  id: string
  token: string
  title: string
  description: string
  skusJson: string
  viewCount: number
  createdAt: string
}

export function ShareBundlesView() {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [selectedSkus, setSelectedSkus] = useState<string[]>(['FLM-ABS', 'FLM-RESIN-STD'])
  const [creating, setCreating] = useState(false)

  const { data: bundles = [] } = useQuery<BundleRow[]>({
    queryKey: ['share-bundles'],
    queryFn: async () => {
      const res = await fetch('/api/share-bundles')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const toggleSku = (sku: string) => {
    setSelectedSkus((prev) => (prev.includes(sku) ? prev.filter((s) => s !== sku) : [...prev, sku]))
  }

  const handleCreate = async () => {
    if (!title.trim() || selectedSkus.length === 0) {
      toast.error('请填写资料包标题并至少勾选 1 个 SKU')
      return
    }
    setCreating(true)
    try {
      const res = await fetch('/api/share-bundles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), description: description.trim(), skus: selectedSkus }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success('公开产品资料分享包已生成')
      setTitle('')
      setDescription('')
      queryClient.invalidateQueries({ queryKey: ['share-bundles'] })
    } catch {
      toast.error('生成分享包失败')
    } finally {
      setCreating(false)
    }
  }

  const copyShareUrl = (token: string) => {
    const url = `${window.location.origin}/share/${token}`
    navigator.clipboard.writeText(url)
    toast.success('公开分享链接已复制到剪贴板')
  }

  const handleDelete = async (id: string) => {
    await fetch(`/api/share-bundles?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    queryClient.invalidateQueries({ queryKey: ['share-bundles'] })
    toast.success('已删除分享包')
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Link2 className="h-5 w-5 text-amber-600" />
          产品资料打包分享中心（免登录公开页）
        </h2>
        <p className="text-xs text-muted-foreground">
          勾选多个 3D 耗材 SKU 一键打包生成专属公开链接（含装箱规格、HS 编码与完整 TDS 参数），直接发给海外客户并统计打开次数
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">创建新资料分享包</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input className="h-9" placeholder="资料包标题（如：2026 NexFab PLA+/PETG/ABS TDS Catalog）" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input className="h-9" placeholder="给客户的简短说明（选填）" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <div className="text-muted-foreground mb-1.5">勾选要打包的耗材 SKU（已选 {selectedSkus.length} 个）：</div>
            <div className="flex flex-wrap gap-1.5 max-h-[150px] overflow-y-auto p-2 rounded border bg-muted/20">
              {FILAMENT_CATALOG_SEED.slice(0, 40).map((item) => {
                const active = selectedSkus.includes(item.sku)
                return (
                  <button
                    key={item.sku}
                    type="button"
                    onClick={() => toggleSku(item.sku)}
                    className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                      active ? 'bg-amber-600 text-white border-amber-600' : 'bg-background hover:bg-muted'
                    }`}
                  >
                    {item.sku} · {item.nameZh}
                  </button>
                )
              })}
            </div>
          </div>
          <Button size="sm" onClick={handleCreate} disabled={creating}>
            <Plus className="h-4 w-4 mr-1" /> {creating ? '生成中…' : '生成客户公开分享链接'}
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {bundles.map((b) => {
          const skus: string[] = (() => { try { return JSON.parse(b.skusJson || '[]') } catch { return [] } })()
          return (
            <Card key={b.id}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">{b.title}</div>
                    <div className="text-muted-foreground mt-0.5">{b.description || `${skus.length} 个 3D 耗材 SKU · TDS 参数包`}</div>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    <Eye className="h-3 w-3 mr-1" /> {b.viewCount} 次查看
                  </Badge>
                </div>
                <div className="flex items-center justify-between pt-2 border-t">
                  <code className="text-[11px] text-muted-foreground">/share/{b.token}</code>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copyShareUrl(b.token)}>
                      <Copy className="h-3 w-3 mr-1" /> 复制链接
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs" asChild>
                      <a href={`/share/${b.token}`} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3 mr-1" /> 预览
                      </a>
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-rose-600" onClick={() => handleDelete(b.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
