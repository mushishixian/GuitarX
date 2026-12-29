import type { Lesson } from '@/beginner/lessons'
import type { AiProviderId, AiQaRecord, AiSettings } from '@/db/aiDb'
import { isTauriRuntime, tauriInvoke } from '@/db/runtime'

export interface AiProviderPreset {
  id: AiProviderId
  label: string
  defaultBaseUrl: string
  defaultModel: string
  placeholderKey: string
  hint: string
}

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    placeholderKey: 'sk-...',
    hint: '性价比高，中文吉他教学理解准确',
  },
  {
    id: 'qwen',
    label: '通义千问 (Qwen)',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    placeholderKey: 'sk-...',
    hint: '阿里云百炼 OpenAI 兼容接口',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    placeholderKey: 'sk-...',
    hint: '支持 GPT-4o / GPT-4.1 系列',
  },
  {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-latest',
    placeholderKey: 'sk-ant-...',
    hint: '使用 Anthropic Messages 接口',
  },
  {
    id: 'gemini',
    label: 'Gemini (Google)',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    placeholderKey: 'AIza...',
    hint: 'Google Gemini REST 接口',
  },
  {
    id: 'moonshot',
    label: 'Kimi (Moonshot)',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    placeholderKey: 'sk-...',
    hint: '月之暗面 OpenAI 兼容接口',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    placeholderKey: '...',
    hint: '智谱开放平台 OpenAI 兼容接口',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    placeholderKey: 'sk-...',
    hint: '聚合多种开源大模型',
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    placeholderKey: 'sk-...',
    hint: '适用于本地 Ollama、OneAPI、NewAPI 等兼容接口',
  },
]

export function getProviderPreset(id: AiProviderId): AiProviderPreset {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0]
}

export function buildGuitarSystemPrompt(lesson?: Lesson | null): string {
  const base = [
    '你是一位耐心、专业、擅长零基础教学的吉他教练（GuitarX AI 助教）。',
    '请用清晰易懂的中文回答学习者的问题，多给可立即上手的具体动作建议（例如手指指型、指尖立起角度、靠近品柱位置、拨片/右手角度、节拍器慢练步骤）。',
    '避免空泛说教，回答尽量结构化、简洁（3-6 个要点），方便练琴时快速阅读。',
  ]

  if (!lesson) return base.join('\n')

  const contextLines = [
    '',
    '【当前学习课程上下文】',
    `- 课程名称：${lesson.title}（${lesson.id}）`,
    `- 课程简介：${lesson.desc}`,
    `- 目标速度：${lesson.targetBpm} BPM`,
    `- 练习目的：${lesson.guide.purpose}`,
    `- 学到内容：${lesson.guide.whatYouLearn.join('；')}`,
    `- 练习步骤：${lesson.guide.steps.join(' -> ')}`,
    `- 常见错误：${lesson.guide.commonMistakes.join('；')}`,
    `- 过关标准：${lesson.guide.passCriteria}`,
  ]

  return [...base, ...contextLines].join('\n')
}

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

async function directBrowserAiChat(params: {
  settings: AiSettings
  systemPrompt: string
  messages: ChatMessage[]
}): Promise<{ answer: string; model: string; provider: string }> {
  const { settings, systemPrompt, messages } = params
  const baseUrl = settings.baseUrl.trim().replace(/\/+$/, '')
  const apiKey = settings.apiKey.trim()
  const model = settings.model.trim()

  if (settings.provider === 'anthropic') {
    const endpoint = baseUrl.endsWith('/messages')
      ? baseUrl
      : baseUrl.endsWith('/v1')
        ? `${baseUrl}/messages`
        : `${baseUrl}/v1/messages`
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1536,
        system: systemPrompt || undefined,
        messages,
      }),
    })
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined
      throw new Error(String(errObj?.message ?? `Anthropic 请求失败 (${resp.status})`))
    }
    const contentArr = Array.isArray(data.content) ? data.content : []
    const text = contentArr
      .map((p) => (p && typeof p === 'object' ? String((p as Record<string, unknown>).text ?? '') : ''))
      .join('\n')
      .trim()
    if (!text) throw new Error('模型返回了空内容')
    return { answer: text, model, provider: settings.provider }
  }

  if (settings.provider === 'gemini') {
    const root = baseUrl.includes('/models') ? baseUrl : `${baseUrl}/models`
    const endpoint = `${root}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
      }),
    })
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined
      throw new Error(String(errObj?.message ?? `Gemini 请求失败 (${resp.status})`))
    }
    const candidates = Array.isArray(data.candidates) ? data.candidates : []
    const first = candidates[0] as Record<string, unknown> | undefined
    const content = first?.content as Record<string, unknown> | undefined
    const parts = Array.isArray(content?.parts) ? content.parts : []
    const text = parts
      .map((p) => (p && typeof p === 'object' ? String((p as Record<string, unknown>).text ?? '') : ''))
      .join('\n')
      .trim()
    if (!text) throw new Error('模型返回了空内容')
    return { answer: text, model, provider: settings.provider }
  }

  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...messages,
      ],
      temperature: 0.5,
    }),
  })
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
  if (!resp.ok) {
    const errObj = data.error as Record<string, unknown> | undefined
    throw new Error(String(errObj?.message ?? `AI 请求失败 (${resp.status})`))
  }
  const choices = Array.isArray(data.choices) ? data.choices : []
  const first = choices[0] as Record<string, unknown> | undefined
  const message = first?.message as Record<string, unknown> | undefined
  const text = String(message?.content ?? '').trim()
  if (!text) throw new Error('模型返回了空内容')
  return { answer: text, model, provider: settings.provider }
}

export async function askGuitarAi(params: {
  settings: AiSettings
  lesson?: Lesson | null
  question: string
  history?: AiQaRecord[]
}): Promise<{ answer: string; model: string; provider: string }> {
  const { settings, lesson, question, history = [] } = params
  if (!settings.apiKey.trim()) {
    throw new Error('请先在“设置”页面配置 AI API Key')
  }
  if (!settings.baseUrl.trim() || !settings.model.trim()) {
    throw new Error('请先在“设置”页面完善 Base URL 和模型名称')
  }

  const systemPrompt = buildGuitarSystemPrompt(lesson)
  const recentHistory = history
    .slice(0, 3)
    .reverse()
    .flatMap<ChatMessage>((item) => [
      { role: 'user', content: item.question },
      { role: 'assistant', content: item.answer },
    ])

  const messages: ChatMessage[] = [
    ...recentHistory,
    { role: 'user', content: question.trim() },
  ]

  // Tauri desktop: forward through Rust (ureq) to avoid browser CORS.
  if (isTauriRuntime()) {
    try {
      const data = await tauriInvoke<{ answer: string; model?: string; provider?: string }>(
        'ai_chat',
        {
          input: {
            provider: settings.provider,
            apiKey: settings.apiKey,
            baseUrl: settings.baseUrl,
            model: settings.model,
            systemPrompt,
            messages,
          },
        },
      )
      if (data?.answer) {
        return {
          answer: data.answer,
          model: data.model ?? settings.model,
          provider: data.provider ?? settings.provider,
        }
      }
      throw new Error('AI 未返回有效内容')
    } catch (err) {
      // Rust command unavailable/failed: fall through to /api/ai/chat + direct browser.
      console.warn('[ai/client] Tauri ai_chat 失败，回退到 HTTP/direct', err)
    }
  }

  try {
    const resp = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: settings.provider,
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        model: settings.model,
        systemPrompt,
        messages,
      }),
    })

    if (resp.status === 404) {
      return directBrowserAiChat({ settings, systemPrompt, messages })
    }

    const data = (await resp.json().catch(() => ({}))) as {
      answer?: string
      model?: string
      provider?: string
      error?: string
    }
    if (!resp.ok) {
      throw new Error(data.error ?? `AI 请求失败 (${resp.status})`)
    }
    if (!data.answer) {
      throw new Error('AI 未返回有效内容')
    }
    return {
      answer: data.answer,
      model: data.model ?? settings.model,
      provider: data.provider ?? settings.provider,
    }
  } catch (err) {
    if (err instanceof TypeError) {
      return directBrowserAiChat({ settings, systemPrompt, messages })
    }
    throw err
  }
}

export async function testAiConnection(
  settings: AiSettings,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await askGuitarAi({
      settings,
      question: '请只回复“连接成功”四个字，不要额外解释。',
      history: [],
    })
    return {
      ok: true,
      message: `连接成功（${res.model}）：${res.answer.slice(0, 40)}`,
    }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}
