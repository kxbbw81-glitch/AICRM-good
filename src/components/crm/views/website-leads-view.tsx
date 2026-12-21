'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Globe2, Send, Webhook } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

interface WebInquiry {
  id: string
  inquiryNo: string
  subject: string | null
  content: string | null
  status: string
  createdAt: string
  customer?: { companyName: string; country: string | null } | null
}

export function WebsiteLeadsView() {
  const queryClient = useQueryClient()
  const [testing, setTesting] = useState(false)

  const { data: list = [], isLoading } = useQuery<WebInquiry[]>({
    queryKey: ['website-leads'],
    queryFn: async () => {
      const res = await fetch('/api/webhooks/website-leads')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const handleTestPush = async () => {
    setTesting(true)
    try {
      const res = await fetch('/api/webhooks/website-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: 'Nordic 3D Lab AB',
          name: 'Erik Lindqvist',
          email: 'erik@nordic3dlab.se',
          country: 'Sweden',
          subject: 'RFQ: 500kg PLA+ & PETG 1.75mm',
          message: 'Looking for factory-direct 1.75mm PLA+ and PETG filaments with RoHS/REACH certificates. Please quote FOB Shenzhen.',
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success(`测试官网询盘已入库：${json.data.inquiryNo}`)
      queryClient.invalidateQueries({ queryKey: ['website-leads'] })
      queryClient.invalidateQueries({ queryKey: ['inquiries'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '测试失败')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Globe2 className="h-5 w-5 text-teal-600" />
            官网询盘接入（nexfab3d.com Webhook）
          </h2>
          <p className="text-xs text-muted-foreground">
            接收官网表单自动建客、联系人 PII 加密与进入线索池，支持 HMAC-SHA256 防伪签名校验
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={handleTestPush} disabled={testing}>
          <Send className="h-4 w-4 mr-1" /> {testing ? '推送中…' : '发送一条测试官网询盘'}
        </Button>
      </div>

      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-xs flex items-center gap-1.5">
            <Webhook className="h-4 w-4 text-sky-600" /> 官网表单对接接口说明
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs space-y-1.5">
          <div><strong>Endpoint：</strong><code className="px-1.5 py-0.5 rounded bg-muted">POST /api/webhooks/website-leads</code></div>
          <div><strong>鉴权 Header：</strong><code className="px-1.5 py-0.5 rounded bg-muted">x-nexfab-signature: sha256=&lt;HMAC&gt;</code> 或 <code className="px-1.5 py-0.5 rounded bg-muted">x-api-key: &lt;WEBSITE_LEAD_HMAC_SECRET&gt;</code></div>
          <div className="text-muted-foreground">JSON 字段：<code>company, name, email, phone, country, subject, message</code></div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>询盘编号</TableHead>
                <TableHead>客户 / 国家</TableHead>
                <TableHead>主题与需求</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>提交时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={5} className="text-center py-8 text-xs text-muted-foreground">加载中…</TableCell></TableRow>
              ) : list.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-center py-10 text-xs text-muted-foreground">暂无官网表单询盘，可点击右上角测试接入</TableCell></TableRow>
              ) : (
                list.map((inq) => (
                  <TableRow key={inq.id}>
                    <TableCell className="font-mono text-xs font-semibold">{inq.inquiryNo}</TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium">{inq.customer?.companyName || '-'}</div>
                      <div className="text-[11px] text-muted-foreground">{inq.customer?.country || '-'}</div>
                    </TableCell>
                    <TableCell className="text-xs max-w-[340px]">
                      <div className="font-medium truncate">{inq.subject}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{inq.content}</div>
                    </TableCell>
                    <TableCell><Badge variant="outline">{inq.status}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{inq.createdAt.slice(0, 16).replace('T', ' ')}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
