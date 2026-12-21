'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Globe, Mail, Radar, UserPlus, XCircle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface ProspectRow {
  id: string
  company: string
  website: string
  domain: string
  country: string
  industry: string
  emailsJson: string
  phonesJson: string
  status: string
  aiSummary: string | null
  createdAt: string
}

export function LeadFinderView() {
  const queryClient = useQueryClient()
  const [website, setWebsite] = useState('')
  const [company, setCompany] = useState('')
  const [country, setCountry] = useState('')
  const [probing, setProbing] = useState(false)

  const { data: leads = [], isLoading } = useQuery<ProspectRow[]>({
    queryKey: ['prospects'],
    queryFn: async () => {
      const res = await fetch('/api/prospects')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleProbe = async () => {
    if (!website.trim() && !company.trim()) {
      toast.error('请至少输入目标客户官网网址或公司名称')
      return
    }
    setProbing(true)
    try {
      const res = await fetch('/api/prospects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ website: website.trim(), company: company.trim(), country: country.trim(), probe: true }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '探测失败')
      toast.success(`探测完成：${json.data.company}`)
      setWebsite('')
      setCompany('')
      setCountry('')
      queryClient.invalidateQueries({ queryKey: ['prospects'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '探测失败')
    } finally {
      setProbing(false)
    }
  }

  const handleAction = async (id: string, action: 'convert' | 'ignore') => {
    const res = await fetch('/api/prospects', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success(action === 'convert' ? '已去重转入正式客户库（邮箱已 PII 加密）' : '已标记忽略')
      queryClient.invalidateQueries({ queryKey: ['prospects'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    } else {
      toast.error(json.error || '操作失败')
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Radar className="h-5 w-5 text-teal-600" />
          AI 找客户 / 官网邮箱探测雷达
        </h2>
        <p className="text-xs text-muted-foreground">
          输入海外 3D 打印经销商/打印农场官网，自动抓取企业邮箱、电话与社媒链接，支持一键去重转入正式客户库
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">快速官网探测</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-5">
            <label className="text-xs text-muted-foreground block mb-1">目标客户官网 URL *</label>
            <Input className="h-9 text-xs" placeholder="例如：https://www.3djake.com" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          <div className="md:col-span-3">
            <label className="text-xs text-muted-foreground block mb-1">公司名（选填，自动抓标题）</label>
            <Input className="h-9 text-xs" placeholder="自动识别" value={company} onChange={(e) => setCompany(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground block mb-1">国家</label>
            <Input className="h-9 text-xs" placeholder="Germany / USA" value={country} onChange={(e) => setCountry(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <Button size="sm" className="w-full h-9" onClick={handleProbe} disabled={probing}>
              <Globe className="h-4 w-4 mr-1" /> {probing ? '探测中…' : '立即探测'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>目标公司 / 域名</TableHead>
                <TableHead>探测到的邮箱</TableHead>
                <TableHead>国家</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>摘要</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={6} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
              ) : leads.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-center py-10 text-xs text-muted-foreground">暂无探测线索，输入目标官网开始抓取海外买家联系方式</TableCell></TableRow>
              ) : (
                leads.map((l) => {
                  const emails: string[] = (() => { try { return JSON.parse(l.emailsJson || '[]') } catch { return [] } })()
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs">
                        <div className="font-medium max-w-[200px] truncate">{l.company}</div>
                        <div className="text-[11px] text-muted-foreground">{l.domain || l.website}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {emails.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {emails.slice(0, 3).map((em) => (
                              <Badge key={em} variant="secondary" className="text-[10px] font-mono">
                                <Mail className="h-2.5 w-2.5 mr-1" /> {em}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">未抓到公开邮箱</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{l.country || '-'}</TableCell>
                      <TableCell>
                        <Badge variant={l.status === 'converted' ? 'default' : 'outline'} className="text-[10px]">
                          {l.status === 'converted' ? '已转客户' : l.status === 'probed' ? '已探测' : l.status === 'ignored' ? '已忽略' : '新线索'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-[11px] text-muted-foreground max-w-[220px] truncate">{l.aiSummary || '-'}</TableCell>
                      <TableCell className="text-right">
                        {l.status !== 'converted' && (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleAction(l.id, 'convert')}>
                              <UserPlus className="h-3.5 w-3.5 mr-1" /> 转客户库
                            </Button>
                            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => handleAction(l.id, 'ignore')}>
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
