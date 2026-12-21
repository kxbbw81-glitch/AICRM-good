import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { getAiConfig } from '@/lib/ai-settings'

interface AnalysisResult {
  intentGrade: 'A' | 'B' | 'C' | 'D'
  stageLabel: string
  summary: string
  painPoints: string[]
  recommendedProducts: string[]
  nextAction: string
  suggestedReplyEn: string
  takeoverRecommended: boolean
}

function heuristicAnalyze(
  customerEmail: string,
  subject: string,
  messages: Array<{ direction: string; bodyText: string | null }>
): AnalysisResult {
  const combined = `${subject} ${messages.map((m) => m.bodyText || '').join(' ')}`.toLowerCase()
  const hasPrice = /price|quote|quotation|moq|fob|cif|cost|usd|invoice|pi\b|order|container/.test(combined)
  const hasSample = /sample|test|trial|spool|tds|datasheet|pla|petg|abs|asa|tpu|resin/.test(combined)
  const isUnsub = /unsubscribe|stop|not interested|no thank/.test(combined)

  const intentGrade: 'A' | 'B' | 'C' | 'D' = isUnsub
    ? 'D'
    : hasPrice && hasSample
      ? 'A'
      : hasPrice || hasSample
        ? 'B'
        : 'C'

  return {
    intentGrade,
    stageLabel: intentGrade === 'A' ? '高意向询价/试样' : intentGrade === 'B' ? '产品咨询中' : intentGrade === 'D' ? '无效/退订' : '初步接触',
    summary: `共 ${messages.length} 封往来邮件（${customerEmail}），系统基于关键词研判为 ${intentGrade} 级意向。建议在「系统管理 → AI 配置」接入大模型以获得深度语义分析。`,
    painPoints: hasPrice ? ['关注价格/MOQ/贸易条款'] : ['待进一步确认采购规模与材质需求'],
    recommendedProducts: hasSample ? ['PLA+ / PETG 标准款试样装'] : ['NexFab 3D 打印耗材全系目录'],
    nextAction: intentGrade === 'A' ? '建议业务员立即人工接管，发送阶梯报价与 TDS 参数表' : '发送产品目录与样品申请链接跟进',
    suggestedReplyEn: `Hi,\n\nThank you for reaching out to NexFab 3D. We have reviewed your inquiry regarding "${subject}".\n\nCould you kindly share your target materials (e.g., PLA+, PETG, ABS, ASA, TPU), estimated monthly quantity, and destination port so we can prepare a tailored FOB/CIF quotation and TDS sheets for you?\n\nBest regards,\nNexFab 3D Export Team`,
    takeoverRecommended: intentGrade === 'A',
  }
}

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const { id } = await context.params
    const thread = await db.museMailThread.findUnique({
      where: { id },
      include: { messages: { orderBy: { sentAt: 'asc' }, take: 20 } },
    })
    if (!thread) {
      return NextResponse.json({ success: false, error: '会话不存在' }, { status: 404 })
    }

    const aiCfg = await getAiConfig()
    let analysis: AnalysisResult = heuristicAnalyze(
      thread.customerEmail,
      thread.subjectLatest,
      thread.messages
    )

    if (aiCfg.configured) {
      const transcript = thread.messages
        .map(
          (m, idx) =>
            `[#${idx + 1} ${m.direction} | ${m.sentAt.toISOString().slice(0, 16)} | ${m.subject}]\n${(m.bodyText || '').slice(0, 1200)}`
        )
        .join('\n\n---\n\n')

      const prompt = `你是 NexFab 3D 打印耗材外贸公司的资深外贸主管。请分析以下客户多封往来邮件，严格返回合法 JSON（不要 markdown 代码块），字段如下：
{
  "intentGrade": "A" | "B" | "C" | "D",
  "stageLabel": "简短中文阶段（如：询价谈判/索要样品/初步咨询/沉默休眠）",
  "summary": "2-3句中文核心结论",
  "painPoints": ["客户关注点1", "关注点2"],
  "recommendedProducts": ["推荐3D耗材型号"],
  "nextAction": "下一步具体动作建议",
  "suggestedReplyEn": "可直接发送的专业英文回复草稿",
  "takeoverRecommended": true 或 false
}

客户邮箱: ${thread.customerEmail}
邮件记录:
${transcript}`

      try {
        const res = await fetch(`${aiCfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${aiCfg.apiKey}`,
          },
          body: JSON.stringify({
            model: aiCfg.model,
            temperature: 0.3,
            messages: [{ role: 'user', content: prompt }],
          }),
        })
        if (res.ok) {
          const data = await res.json()
          const raw = String(data?.choices?.[0]?.message?.content || '')
          const jsonMatch = raw.match(/\{[\s\S]*\}/)
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0])
            if (['A', 'B', 'C', 'D'].includes(parsed.intentGrade)) {
              analysis = {
                intentGrade: parsed.intentGrade,
                stageLabel: String(parsed.stageLabel || analysis.stageLabel),
                summary: String(parsed.summary || analysis.summary),
                painPoints: Array.isArray(parsed.painPoints) ? parsed.painPoints.map(String) : analysis.painPoints,
                recommendedProducts: Array.isArray(parsed.recommendedProducts) ? parsed.recommendedProducts.map(String) : analysis.recommendedProducts,
                nextAction: String(parsed.nextAction || analysis.nextAction),
                suggestedReplyEn: String(parsed.suggestedReplyEn || analysis.suggestedReplyEn),
                takeoverRecommended: Boolean(parsed.takeoverRecommended),
              }
            }
          }
        }
      } catch (llmErr) {
        console.warn('LLM analyze fallback to heuristic:', llmErr)
      }
    }

    const updated = await db.museMailThread.update({
      where: { id },
      data: {
        intentGrade: analysis.intentGrade,
        stageLabel: analysis.stageLabel,
        aiAnalysisJson: JSON.stringify(analysis),
        aiAnalyzedAt: new Date(),
      },
    })

    return NextResponse.json({
      success: true,
      data: { thread: updated, analysis },
    })
  } catch (error) {
    console.error('Muse mail analyze error:', error)
    return NextResponse.json({ success: false, error: 'AI 分析失败' }, { status: 500 })
  }
}
