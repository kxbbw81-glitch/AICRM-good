'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { MailPlus, Play, Plus, Send, Users } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'

interface RecipientRow {
  id: string
  email: string
  name: string
  company: string
  currentStep: number
  status: string
  lastSentAt: string | null
}

interface SequenceRow {
  id: string
  name: string
  mailbox: string
  status: string
  stepsJson: string
  sentCount: number
  replyCount: number
  recipients: RecipientRow[]
}

export function OutreachView() {
  const queryClient = useQueryClient()
  const [newName, setNewName] = useState('')
  const [newMailbox, setNewMailbox] = useState('')
  const [creating, setCreating] = useState(false)
  const [selectedSeqId, setSelectedSeqId] = useState<string | null>(null)
  const [recipientsText, setRecipientsText] = useState('')
  const [dispatching, setDispatching] = useState(false)

  const { data: sequences = [] } = useQuery<SequenceRow[]>({
    queryKey: ['outreach-sequences'],
    queryFn: async () => {
      const res = await fetch('/api/outreach')
      const json = await res.json()
      return json.success ? (json.data || []) : []
    },
  })

  const activeSeq = sequences.find((s) => s.id === selectedSeqId) || sequences[0] || null
  const steps: Array<{ stepNo: number; delayDays: number; subject: string; body: string }> = (() => {
    if (!activeSeq) return []
    try { return JSON.parse(activeSeq.stepsJson || '[]') } catch { return [] }
  })()

  const handleCreateSeq = async () => {
    if (!newName.trim()) {
      toast.error('请输入开发信序列名称')
      return
    }
    setCreating(true)
    try {
      const res = await fetch('/api/outreach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), mailbox: newMailbox.trim() }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success('已创建 3 轮开发信序列（预置 3D 耗材开发模板）')
      setNewName('')
      setSelectedSeqId(json.data.id)
      queryClient.invalidateQueries({ queryKey: ['outreach-sequences'] })
    } catch {
      toast.error('创建失败')
    } finally {
      setCreating(false)
    }
  }

  const handleAddRecipients = async () => {
    if (!activeSeq || !recipientsText.trim()) return
    const rows = recipientsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [email, name, company] = line.split(/[,\t]/).map((s) => s.trim())
        return { email, name, company }
      })

    const res = await fetch('/api/outreach', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add_recipients', sequenceId: activeSeq.id, recipients: rows }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success(`已加入 ${json.added} 位收件人`)
      setRecipientsText('')
      queryClient.invalidateQueries({ queryKey: ['outreach-sequences'] })
    }
  }

  const handleDispatch = async () => {
    if (!activeSeq) return
    setDispatching(true)
    try {
      const res = await fetch('/api/outreach', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dispatch_next', sequenceId: activeSeq.id }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success(`已将 ${json.queued} 封下一轮开发信推送到 Hostinger 直连发信队列`)
      queryClient.invalidateQueries({ queryKey: ['outreach-sequences'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '推送失败')
    } finally {
      setDispatching(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <MailPlus className="h-5 w-5 text-teal-600" />
          多轮开发信序列（Outreach Sequences）
        </h2>
        <p className="text-xs text-muted-foreground">
          支持 3 轮自动化外贸开发信模板（支持 {'{{company}}'} / {'{{name}}'} 变量），一键推送至 Hostinger 15 邮箱发信队列
        </p>
      </div>

      {/* Create Sequence Bar */}
      <Card>
        <CardContent className="p-3 flex flex-wrap gap-2 items-center">
          <Input className="h-9 text-xs flex-1 min-w-[200px]" placeholder="新序列名称（如：欧洲 3D 打印农场 Q1 开发）" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Input className="h-9 text-xs w-[220px]" placeholder="发件邮箱（如 sales1@nexfab3d.com）" value={newMailbox} onChange={(e) => setNewMailbox(e.target.value)} />
          <Button size="sm" className="h-9" onClick={handleCreateSeq} disabled={creating}>
            <Plus className="h-4 w-4 mr-1" /> 新建 3 轮开发序列
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Sequence List */}
        <Card className="lg:col-span-4">
          <CardHeader className="py-3"><CardTitle className="text-sm">开发信序列 ({sequences.length})</CardTitle></CardHeader>
          <CardContent className="p-2 space-y-1.5">
            {sequences.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">暂无序列，请先在上方创建</p>
            ) : (
              sequences.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSeqId(s.id)}
                  className={`w-full text-left p-3 rounded-md border text-xs transition-colors ${
                    activeSeq?.id === s.id ? 'border-teal-500 bg-teal-50/40 dark:bg-teal-950/20' : 'hover:bg-muted/50'
                  }`}
                >
                  <div className="font-semibold flex items-center justify-between">
                    <span>{s.name}</span>
                    <Badge variant="secondary" className="text-[10px]">已发 {s.sentCount}</Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-1">
                    {s.mailbox || '默认邮箱'} · {s.recipients.length} 位收件人
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        {/* Right: Steps & Recipients */}
        <div className="lg:col-span-8 space-y-4">
          {!activeSeq ? (
            <Card><CardContent className="py-12 text-center text-xs text-muted-foreground">选择左侧开发信序列查看轮次模板与收件人</CardContent></Card>
          ) : (
            <>
              <Card>
                <CardHeader className="py-3 flex flex-row items-center justify-between">
                  <CardTitle className="text-sm">{activeSeq.name} · 轮次模板 ({steps.length} 轮)</CardTitle>
                  <Button size="sm" onClick={handleDispatch} disabled={dispatching || activeSeq.recipients.length === 0}>
                    <Play className="h-3.5 w-3.5 mr-1" />
                    {dispatching ? '推送中…' : '推送下一轮到 Hostinger 发信队列'}
                  </Button>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {steps.map((st) => (
                    <div key={st.stepNo} className="p-2.5 rounded border bg-muted/20">
                      <div className="font-semibold">第 {st.stepNo} 轮（间隔 {st.delayDays} 天）· {st.subject}</div>
                      <p className="text-muted-foreground mt-1 line-clamp-2 whitespace-pre-wrap">{st.body}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="py-3">
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <Users className="h-4 w-4" /> 批量添加收件人（每行一条：邮箱,姓名,公司名）
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Textarea
                    rows={3}
                    className="text-xs font-mono"
                    placeholder={'buyer@europrint3d.de,Lukas,EuroPrint 3D\npurchasing@makerhub.co.uk,Sarah,MakerHub UK'}
                    value={recipientsText}
                    onChange={(e) => setRecipientsText(e.target.value)}
                  />
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-muted-foreground">当前收件人：{activeSeq.recipients.length} 人</span>
                    <Button size="sm" variant="outline" onClick={handleAddRecipients} disabled={!recipientsText.trim()}>
                      <Send className="h-3.5 w-3.5 mr-1" /> 加入序列
                    </Button>
                  </div>
                  {activeSeq.recipients.length > 0 && (
                    <div className="pt-2 space-y-1 max-h-[200px] overflow-y-auto">
                      {activeSeq.recipients.map((r) => (
                        <div key={r.id} className="flex items-center justify-between text-xs p-2 rounded border">
                          <span><strong>{r.email}</strong> ({r.company || r.name})</span>
                          <Badge variant="outline" className="text-[10px]">
                            第 {r.currentStep} 轮 · {r.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
