'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Bot,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCcw,
  Search,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface MailThread {
  id: string
  mailbox: string
  customerEmail: string
  customerName: string
  company: string
  country: string
  takeoverStatus: string
  takeoverBy: string
  subjectLatest: string
  snippetLatest: string
  lastDirection: string
  lastMessageAt: string
  messageCount: number
  inboundCount: number
  museReplyCount: number
  humanReplyCount: number
  unreadCount: number
  intentGrade: string
  stageLabel: string
  aiAnalysisJson: string | null
  aiAnalyzedAt: string | null
}

interface MailMessage {
  id: string
  direction: string
  fromEmail: string
  fromName: string
  toEmail: string
  subject: string
  bodyText: string | null
  sentAt: string
}

interface OutboxItem {
  id: string
  subject: string
  bodyText: string
  status: string
  errorMessage: string | null
  createdByName: string
  createdAt: string
  sentAt: string | null
}

interface ThreadDetail extends MailThread {
  messages: MailMessage[]
  outboxItems: OutboxItem[]
}

const GRADE_STYLE: Record<string, string> = {
  A: 'bg-rose-100 text-rose-700 border-rose-200',
  B: 'bg-amber-100 text-amber-700 border-amber-200',
  C: 'bg-sky-100 text-sky-700 border-sky-200',
  D: 'bg-slate-100 text-slate-600 border-slate-200',
}

export function MailCollabView() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [mailboxFilter, setMailboxFilter] = useState('all')
  const [gradeFilter, setGradeFilter] = useState('all')
  const [takeoverFilter, setTakeoverFilter] = useState('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replySubject, setReplySubject] = useState('')
  const [replyBody, setReplyBody] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [sending, setSending] = useState(false)

  const { data: listResp, isLoading, refetch } = useQuery({
    queryKey: ['muse-mail-threads', search, mailboxFilter, gradeFilter, takeoverFilter],
    queryFn: async () => {
      const qs = new URLSearchParams()
      if (search) qs.set('search', search)
      if (mailboxFilter !== 'all') qs.set('mailbox', mailboxFilter)
      if (gradeFilter !== 'all') qs.set('intentGrade', gradeFilter)
      if (takeoverFilter !== 'all') qs.set('takeoverStatus', takeoverFilter)
      const res = await fetch(`/api/muse-mail/threads?${qs.toString()}`)
      return res.json()
    },
  })

  const threads: MailThread[] = listResp?.data || []
  const stats = listResp?.stats || { totalCount: 0, highIntentCount: 0, humanTakeoverCount: 0, pendingOutboxCount: 0 }
  const mailboxes: string[] = listResp?.mailboxes || []

  const activeId = selectedId || threads[0]?.id || null

  const { data: detailResp, refetch: refetchDetail } = useQuery({
    queryKey: ['muse-mail-thread-detail', activeId],
    enabled: Boolean(activeId),
    queryFn: async () => {
      const res = await fetch(`/api/muse-mail/threads/${activeId}`)
      return res.json()
    },
  })

  const detail: ThreadDetail | null = detailResp?.data || null
  const parsedAi = (() => {
    if (!detail?.aiAnalysisJson) return null
    try {
      return JSON.parse(detail.aiAnalysisJson)
    } catch {
      return null
    }
  })()

  const handleAnalyze = async () => {
    if (!activeId) return
    setAnalyzing(true)
    try {
      const res = await fetch(`/api/muse-mail/threads/${activeId}/analyze`, { method: 'POST' })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '分析失败')
      toast.success(`AI 分析完成：${json.data.analysis.intentGrade} 级 · ${json.data.analysis.stageLabel}`)
      await Promise.all([refetchDetail(), refetch()])
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '分析失败')
    } finally {
      setAnalyzing(false)
    }
  }

  const handleToggleTakeover = async (nextStatus: string) => {
    if (!activeId) return
    try {
      const res = await fetch(`/api/muse-mail/threads/${activeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ takeoverStatus: nextStatus }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error)
      toast.success(nextStatus === 'human_takeover' ? '已切换为人工接管' : '已交回 Muse AI 跟进')
      await Promise.all([refetchDetail(), refetch()])
    } catch {
      toast.error('切换接管状态失败')
    }
  }

  const handleEnqueueReply = async () => {
    if (!detail || !replyBody.trim()) {
      toast.error('请填写回复内容')
      return
    }
    setSending(true)
    try {
      const res = await fetch('/api/muse-mail/outbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: detail.id,
          subject: replySubject.trim() || `Re: ${detail.subjectLatest}`,
          bodyText: replyBody.trim(),
          switchToHuman: true,
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '提交失败')
      toast.success('已加入 Hostinger 直连发信队列，同步 Worker 将自动发出')
      setReplyBody('')
      setReplySubject('')
      await Promise.all([refetchDetail(), refetch()])
      queryClient.invalidateQueries({ queryKey: ['muse-mail-threads'] })
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '发送失败')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Mail className="h-5 w-5 text-teal-600" />
            Hostinger 15 邮箱 & Muse 邮件协同分析
          </h2>
          <p className="text-xs text-muted-foreground">
            Webhook 入口：<code className="px-1 py-0.5 rounded bg-muted">POST /api/muse-mail/webhook</code> · 发信队列：<code className="px-1 py-0.5 rounded bg-muted">/api/muse-mail/outbox</code>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <RefreshCcw className="h-4 w-4 mr-1" /> 刷新会话
        </Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">邮件会话总数</div><div className="text-2xl font-bold mt-1">{stats.totalCount}</div></CardContent></Card>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">A / B 高意向客户</div><div className="text-2xl font-bold text-rose-600 mt-1">{stats.highIntentCount}</div></CardContent></Card>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">人工已接管</div><div className="text-2xl font-bold text-teal-600 mt-1">{stats.humanTakeoverCount}</div></CardContent></Card>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">Hostinger 待发队列</div><div className="text-2xl font-bold text-amber-600 mt-1">{stats.pendingOutboxCount}</div></CardContent></Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input placeholder="搜索客户邮箱 / 公司 / 邮件主题…" className="h-9 pl-8 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={mailboxFilter} onValueChange={setMailboxFilter}>
          <SelectTrigger className="h-9 w-[200px] text-xs"><SelectValue placeholder="全部邮箱" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部 15 个 Hostinger 邮箱</SelectItem>
            {mailboxes.map((mb) => <SelectItem key={mb} value={mb}>{mb}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={gradeFilter} onValueChange={setGradeFilter}>
          <SelectTrigger className="h-9 w-[120px] text-xs"><SelectValue placeholder="意向等级" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部等级</SelectItem>
            <SelectItem value="A">A 级高意向</SelectItem>
            <SelectItem value="B">B 级中意向</SelectItem>
            <SelectItem value="C">C 级一般</SelectItem>
            <SelectItem value="D">D 级无效</SelectItem>
          </SelectContent>
        </Select>
        <Select value={takeoverFilter} onValueChange={setTakeoverFilter}>
          <SelectTrigger className="h-9 w-[130px] text-xs"><SelectValue placeholder="接管状态" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="ai_active">Muse AI 跟进</SelectItem>
            <SelectItem value="human_takeover">人工接管中</SelectItem>
            <SelectItem value="closed">已结束</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Split Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Thread List */}
        <Card className="lg:col-span-4 max-h-[680px] flex flex-col">
          <CardHeader className="py-3 px-4 border-b">
            <CardTitle className="text-sm">会话列表 ({threads.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-2 overflow-y-auto space-y-1.5 flex-1">
            {isLoading ? (
              <p className="text-xs text-muted-foreground text-center py-8">加载中…</p>
            ) : threads.length === 0 ? (
              <div className="text-xs text-muted-foreground text-center py-10 space-y-2">
                <p>暂无同步的邮件会话</p>
                <p className="text-[11px]">请运行 <code className="px-1 bg-muted rounded">workers/sync-hostinger-to-crm.mjs</code> 推送 15 邮箱记录</p>
              </div>
            ) : (
              threads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-3 rounded-md border transition-colors ${
                    activeId === t.id
                      ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/30'
                      : 'hover:bg-muted/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold truncate">{t.customerName || t.customerEmail}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {t.intentGrade && (
                        <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${GRADE_STYLE[t.intentGrade] || ''}`}>
                          {t.intentGrade}级
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                        {t.takeoverStatus === 'human_takeover' ? '人工' : 'AI'}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-xs font-medium truncate mt-1">{t.subjectLatest}</p>
                  <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{t.snippetLatest}</p>
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground mt-1.5">
                    <span className="truncate max-w-[160px]">{t.mailbox}</span>
                    <span>{t.messageCount} 封 · {t.lastMessageAt?.slice(0, 10)}</span>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        {/* Thread Detail + AI Analysis + Direct Reply */}
        <div className="lg:col-span-8 space-y-4">
          {!detail ? (
            <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">选择左侧邮件会话查看多封邮件时间线与 AI 分析</CardContent></Card>
          ) : (
            <>
              {/* Action & AI Card */}
              <Card>
                <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{detail.subjectLatest}</CardTitle>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      客户：{detail.customerEmail} · 归属邮箱：{detail.mailbox || '未指定'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" variant="outline" onClick={handleAnalyze} disabled={analyzing}>
                      <Sparkles className="h-3.5 w-3.5 mr-1 text-purple-600" />
                      {analyzing ? 'AI 分析中…' : 'AI 多邮件分析'}
                    </Button>
                    {detail.takeoverStatus === 'human_takeover' ? (
                      <Button size="sm" variant="secondary" onClick={() => handleToggleTakeover('ai_active')}>
                        <Bot className="h-3.5 w-3.5 mr-1" /> 交回 Muse AI
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => handleToggleTakeover('human_takeover')}>
                        <UserCheck className="h-3.5 w-3.5 mr-1" /> 人工接管
                      </Button>
                    )}
                  </div>
                </CardHeader>
                {parsedAi && (
                  <CardContent className="pt-2 space-y-2 text-xs border-t bg-purple-50/30 dark:bg-purple-950/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge className={GRADE_STYLE[parsedAi.intentGrade] || ''}>意向 {parsedAi.intentGrade} 级</Badge>
                        <Badge variant="outline">{parsedAi.stageLabel}</Badge>
                        {parsedAi.takeoverRecommended && <Badge variant="destructive">建议人工接管</Badge>}
                      </div>
                      {parsedAi.suggestedReplyEn && (
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto p-0 text-xs"
                          onClick={() => {
                            setReplySubject(`Re: ${detail.subjectLatest}`)
                            setReplyBody(parsedAi.suggestedReplyEn)
                            toast.success('已填入 AI 建议英文回复草稿')
                          }}
                        >
                          一键填入回复框
                        </Button>
                      )}
                    </div>
                    <p className="leading-relaxed"><strong>核心结论：</strong>{parsedAi.summary}</p>
                    <p className="text-muted-foreground"><strong>下一步建议：</strong>{parsedAi.nextAction}</p>
                  </CardContent>
                )}
              </Card>

              {/* Message Timeline */}
              <Card>
                <CardHeader className="py-3 border-b">
                  <CardTitle className="text-sm">往来邮件时间线 ({detail.messages.length})</CardTitle>
                </CardHeader>
                <CardContent className="p-4 space-y-3 max-h-[320px] overflow-y-auto">
                  {detail.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-lg border text-xs ${
                        m.direction === 'inbound'
                          ? 'bg-muted/30'
                          : m.direction === 'outbound_human'
                            ? 'bg-teal-50/50 dark:bg-teal-950/30 border-teal-200'
                            : 'bg-purple-50/40 dark:bg-purple-950/20 border-purple-200'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-semibold">
                          {m.direction === 'inbound' ? '客户来信' : m.direction === 'outbound_human' ? '人工回复' : 'Muse AI 回复'}
                          {' · '}
                          {m.fromEmail}
                        </span>
                        <span className="text-muted-foreground">{m.sentAt?.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                      <pre className="whitespace-pre-wrap font-sans leading-relaxed text-foreground/90">
                        {m.bodyText || '(无正文)'}
                      </pre>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* Direct Hostinger Reply Outbox */}
              <Card>
                <CardHeader className="py-3 border-b">
                  <CardTitle className="text-sm flex items-center justify-between">
                    <span>直连 Hostinger 回复（经发信队列发送）</span>
                    {detail.outboxItems.length > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        最近队列：{detail.outboxItems[0].status === 'sent' ? '已发送' : detail.outboxItems[0].status === 'failed' ? '发送失败' : '待发出'}
                      </span>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 space-y-2.5">
                  <Input
                    placeholder={`主题：Re: ${detail.subjectLatest}`}
                    className="h-8 text-xs"
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                  />
                  <Textarea
                    rows={5}
                    placeholder="输入回复内容（或点击上方 AI 建议草稿一键填入）…"
                    className="text-xs"
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                  />
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                      {detail.outboxItems[0]?.status === 'sent' ? (
                        <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> 上一封已通过 Hostinger 发出</>
                      ) : detail.outboxItems[0]?.status === 'pending' ? (
                        <><Clock className="h-3.5 w-3.5 text-amber-600" /> 有待发邮件排队中…</>
                      ) : (
                        <span>将使用邮箱 {detail.mailbox || '默认业务邮箱'} 发送</span>
                      )}
                    </div>
                    <Button size="sm" onClick={handleEnqueueReply} disabled={sending || !replyBody.trim()}>
                      <Send className="h-3.5 w-3.5 mr-1" />
                      {sending ? '提交中…' : '加入 Hostinger 发信队列'}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
