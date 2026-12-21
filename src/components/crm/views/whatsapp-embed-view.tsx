'use client'

import { useState } from 'react'
import { ExternalLink, MessageCircle, RefreshCw, Settings2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

const STORAGE_KEY = 'nexfab_whatsapp_plugin_url'
const DEFAULT_URL =
  process.env.NEXT_PUBLIC_WHATSAPP_PLUGIN_URL || 'http://127.0.0.1:5193/whatsapp-plugin/'

export function WhatsAppEmbedView() {
  const [url, setUrl] = useState<string>(() => {
    if (typeof window === 'undefined') return DEFAULT_URL
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_URL
  })
  const [draftUrl, setDraftUrl] = useState(url)
  const [showConfig, setShowConfig] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const handleSaveUrl = () => {
    const next = draftUrl.trim() || DEFAULT_URL
    setUrl(next)
    localStorage.setItem(STORAGE_KEY, next)
    setShowConfig(false)
    setReloadKey((k) => k + 1)
    toast.success('WhatsApp 插件地址已更新')
  }

  return (
    <div className="space-y-3 h-[calc(100vh-110px)] flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            WhatsApp 外贸沟通插件（独立微服务挂载）
          </h2>
          <p className="text-xs text-muted-foreground">
            当前挂载地址：<code className="px-1 py-0.5 rounded bg-muted">{url}</code>（Baileys/Meta + Socket.IO + 实时 AI 翻译）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowConfig((s) => !s)}>
            <Settings2 className="h-4 w-4 mr-1" /> 配置地址
          </Button>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
            <RefreshCw className="h-4 w-4 mr-1" /> 刷新
          </Button>
          <Button size="sm" asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4 mr-1" /> 新窗口打开
            </a>
          </Button>
        </div>
      </div>

      {showConfig && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-xs">配置独立 WhatsApp 插件服务地址（如 LM-01 内网或反向代理路径）</CardTitle>
          </CardHeader>
          <CardContent className="pb-3 flex gap-2">
            <Input
              className="h-8 text-xs"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="http://127.0.0.1:5193/whatsapp-plugin/"
            />
            <Button size="sm" className="h-8" onClick={handleSaveUrl}>保存并重载</Button>
          </CardContent>
        </Card>
      )}

      <Card className="flex-1 overflow-hidden">
        <iframe
          key={reloadKey}
          src={url}
          title="NexFab WhatsApp Plugin"
          className="w-full h-full border-0 bg-background"
          allow="clipboard-read; clipboard-write; microphone; camera"
        />
      </Card>
    </div>
  )
}
