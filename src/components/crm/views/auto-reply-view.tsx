'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { BellRing, Bot, Plus, Send, Trash2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface RuleRow {
  id: string
  name: string
  channel: string
  keywords: string
  replyTemplate: string
  enabled: boolean
  hitCount: number
}

export function AutoReplyView() {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [channel, setChannel] = useState('email')
  const [keywords, setKeywords] = useState('')
  const [replyTemplate, setReplyTemplate] = useState('')
  const [wecomWebhook, setWecomWebhook] = useState('')
  const [testingWecom, setTestingWecom] = useState(false)

  const { data: resp } = useQuery({
    queryKey: ['auto-reply-rules'],
    queryFn: async () => {
      const res = await fetch('/api/auto-reply')
      return res.json()
    },
  })

  useEffect(() => {
    if (typeof resp?.wecomWebhook === 'string') setWecomWebhook(resp.wecomWebhook)
  }, [resp?.wecomWebhook])

  const rules: RuleRow[] = resp?.data || []

  const handleAddRule = async () => {
    if (!name.trim() || !replyTemplate.trim()) {
      toast.error('请填写规则名称与回复模板')
      return
    }
    const res = await fetch('/api/auto-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, channel, keywords, replyTemplate }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success('已添加自动回复草稿规则')
      setName('')
      setKeywords('')
      setReplyTemplate('')
      queryClient.invalidateQueries({ queryKey: ['auto-reply-rules'] })
    }
  }

  const handleToggle = async (id: string, enabled: boolean) => {
    await fetch('/api/auto-reply', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, enabled }),
    })
    queryClient.invalidateQueries({ queryKey: ['auto-reply-rules'] })
  }

  const handleSaveWecom = async () => {
    const res = await fetch('/api/auto-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save_wecom', wecomWebhook }),
    })
    const json = await res.json()
    if (json.success) toast.success('企业微信群机器人地址已保存')
  }

  const handleTestWecom = async () => {
    setTestingWecom(true)
    try {
      const res = await fetch('/api/auto-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_wecom', wecomWebhook }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success('企业微信测试消息已发送，请检查群通知')
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '发送失败')
    } finally {
      setTestingWecom(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Bot className="h-5 w-5 text-teal-600" />
          AI 自动回复规则 & 企业微信群通知推送
        </h2>
        <p className="text-xs text-muted-foreground">
          配置关键词自动生成回复草稿规则（保留人工确认边界），以及配置企业微信群机器人接收高意向询盘/低毛利审批提醒
        </p>
      </div>

      {/* WeCom Push Card */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <BellRing className="h-4 w-4 text-emerald-600" /> 企业微信群机器人 Webhook 通知
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Input
            className="h-9 text-xs flex-1 min-w-[260px]"
            placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
            value={wecomWebhook}
            onChange={(e) => setWecomWebhook(e.target.value)}
          />
          <Button size="sm" variant="outline" className="h-9" onClick={handleSaveWecom}>保存地址</Button>
          <Button size="sm" className="h-9" onClick={handleTestWecom} disabled={testingWecom}>
            <Send className="h-3.5 w-3.5 mr-1" /> {testingWecom ? '发送中…' : '发送测试通知'}
          </Button>
        </CardContent>
      </Card>

      {/* Add Auto-Reply Rule */}
      <Card>
        <CardHeader className="py-3"><CardTitle className="text-sm">新增关键词自动回复草稿规则</CardTitle></CardHeader>
        <CardContent className="space-y-2.5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Input className="h-9" placeholder="规则名称（如：客户索要 TDS / 样品）" value={name} onChange={(e) => setName(e.target.value)} />
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="email">邮件渠道</SelectItem>
                <SelectItem value="whatsapp">WhatsApp 渠道</SelectItem>
                <SelectItem value="website">官网询盘</SelectItem>
              </SelectContent>
            </Select>
            <Input className="h-9" placeholder="触发关键词（逗号分隔：tds,sample,datasheet）" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
          </div>
          <Textarea rows={3} placeholder="自动生成的回复草稿内容…" value={replyTemplate} onChange={(e) => setReplyTemplate(e.target.value)} />
          <Button size="sm" onClick={handleAddRule}><Plus className="h-4 w-4 mr-1" /> 添加规则</Button>
        </CardContent>
      </Card>

      {/* Rule List */}
      <div className="space-y-2">
        {rules.map((r) => (
          <Card key={r.id}>
            <CardContent className="p-3 flex items-start justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="font-semibold flex items-center gap-2">
                  <span>{r.name}</span>
                  <Badge variant="outline">{r.channel}</Badge>
                  {r.keywords && <span className="text-muted-foreground font-normal">关键词：{r.keywords}</span>}
                </div>
                <p className="text-muted-foreground whitespace-pre-wrap">{r.replyTemplate}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Switch checked={r.enabled} onCheckedChange={(v) => handleToggle(r.id, v)} />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-rose-600"
                  onClick={async () => {
                    await fetch(`/api/auto-reply?id=${encodeURIComponent(r.id)}`, { method: 'DELETE' })
                    queryClient.invalidateQueries({ queryKey: ['auto-reply-rules'] })
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
