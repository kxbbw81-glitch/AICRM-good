'use client'

import { useEffect, useState } from 'react'
import { Clock, Moon, Sun } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

const MARKETS = [
  { city: '深圳 / 北京', country: '中国（本地）', tz: 'Asia/Shanghai', flag: '🇨🇳' },
  { city: '纽约 / 多伦多', country: '美东 / 加东', tz: 'America/New_York', flag: '🇺🇸' },
  { city: '洛杉矶', country: '美西', tz: 'America/Los_Angeles', flag: '🇺🇸' },
  { city: '伦敦', country: '英国', tz: 'Europe/London', flag: '🇬🇧' },
  { city: '柏林 / 巴黎 / 阿姆斯特丹', country: '欧洲中部', tz: 'Europe/Berlin', flag: '🇩🇪' },
  { city: '迪拜', country: '阿联酋 / 中东', tz: 'Asia/Dubai', flag: '🇦🇪' },
  { city: '悉尼 / 墨尔本', country: '澳大利亚', tz: 'Australia/Sydney', flag: '🇦🇺' },
  { city: '东京', country: '日本', tz: 'Asia/Tokyo', flag: '🇯🇵' },
  { city: '圣保罗', country: '巴西 / 南美', tz: 'America/Sao_Paulo', flag: '🇧🇷' },
]

export function WorldClockView() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Clock className="h-5 w-5 text-purple-600" />
          全球客户世界时钟 & 最佳外联时段
        </h2>
        <p className="text-xs text-muted-foreground">
          实时查看欧美澳亚主要 3D 打印市场当地时间，绿色标注当前处于当地 09:00–18:00 黄金工作时段（最适合打电话/发 WhatsApp/发开发信）
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {MARKETS.map((m) => {
          const timeStr = new Intl.DateTimeFormat('zh-CN', {
            timeZone: m.tz,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          }).format(now)
          const dateStr = new Intl.DateTimeFormat('zh-CN', {
            timeZone: m.tz,
            month: '2-digit',
            day: '2-digit',
            weekday: 'short',
          }).format(now)
          const hour = Number(
            new Intl.DateTimeFormat('en-US', {
              timeZone: m.tz,
              hour: '2-digit',
              hour12: false,
            }).format(now)
          )
          const isWorkHour = hour >= 9 && hour < 18

          return (
            <Card key={m.tz} className={isWorkHour ? 'border-emerald-300 bg-emerald-50/20 dark:bg-emerald-950/10' : ''}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold flex items-center gap-1.5">
                    <span>{m.flag}</span>
                    <span>{m.city}</span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">{m.country} · {dateStr}</div>
                  <div className="mt-2">
                    {isWorkHour ? (
                      <Badge className="bg-emerald-100 text-emerald-700 text-[10px]">
                        <Sun className="h-3 w-3 mr-1" /> 黄金办公时段（宜外联）
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        <Moon className="h-3 w-3 mr-1" /> 非办公时段（建议定时发信）
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="text-2xl font-mono font-bold tracking-tight">{timeStr}</div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
