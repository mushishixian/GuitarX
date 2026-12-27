import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Sparkles,
  Trash2,
  AlertCircle,
} from 'lucide-react'

import { AI_PROVIDERS, getProviderPreset, testAiConnection } from '@/ai/client'
import {
  clearQaRecords,
  DEFAULT_AI_SETTINGS,
  getDbInfo,
  listQaRecords,
  loadAiSettings,
  saveAiSettings,
  type AiProviderId,
  type AiSettings,
  type DbStatusInfo,
} from '@/db/aiDb'

interface SettingsPageProps {
  onGoLearn?: () => void
}

const cardClass =
  'rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-sm'

const inputClass =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[rgb(var(--acc))] focus:outline-none'

export default function SettingsPage({ onGoLearn }: SettingsPageProps) {
  const [settings, setSettings] = useState<AiSettings>(DEFAULT_AI_SETTINGS)
  const [showKey, setShowKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [dbInfo, setDbInfo] = useState<DbStatusInfo | null>(null)
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'success' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    let active = true
    void Promise.all([loadAiSettings(), getDbInfo()])
      .then(([loadedSettings, info]) => {
        if (!active) return
        setSettings(loadedSettings)
        setDbInfo(info)
      })
      .catch((err) => {
        if (!active) return
        setStatusBanner({
          kind: 'error',
          text: err instanceof Error ? err.message : '加载设置失败',
        })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleSelectProvider = (id: AiProviderId) => {
    const preset = getProviderPreset(id)
    setSettings((prev) => ({
      ...prev,
      provider: id,
      baseUrl: preset.defaultBaseUrl,
      model: preset.defaultModel,
    }))
    setStatusBanner(null)
  }

  const handleSave = async () => {
    setSaving(true)
    setStatusBanner(null)
    try {
      const saved = await saveAiSettings({
        provider: settings.provider,
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        model: settings.model,
      })
      setSettings(saved)
      const info = await getDbInfo()
      setDbInfo(info)
      setStatusBanner({
        kind: 'success',
        text: 'AI 配置已保存到本地数据库',
      })
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : '保存失败',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setStatusBanner(null)
    try {
      const saved = await saveAiSettings({
        provider: settings.provider,
        apiKey: settings.apiKey,
        baseUrl: settings.baseUrl,
        model: settings.model,
      })
      setSettings(saved)
      const result = await testAiConnection(saved)
      setStatusBanner({
        kind: result.ok ? 'success' : 'error',
        text: result.message,
      })
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : '测试连接失败',
      })
    } finally {
      setTesting(false)
    }
  }

  const handleExportQa = async () => {
    try {
      const records = await listQaRecords({ limit: 500 })
      const blob = new Blob([JSON.stringify(records, null, 2)], {
        type: 'application/json;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `guitarx-ai-qa-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setStatusBanner({
        kind: 'success',
        text: `已导出 ${records.length} 条问答记录`,
      })
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : '导出失败',
      })
    }
  }

  const handleClearQa = async () => {
    try {
      const count = await clearQaRecords()
      setConfirmClear(false)
      const info = await getDbInfo()
      setDbInfo(info)
      setStatusBanner({
        kind: 'success',
        text: `已清空 ${count} 条历史问答记录`,
      })
    } catch (err) {
      setStatusBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : '清空失败',
      })
    }
  }

  const currentPreset = getProviderPreset(settings.provider)

  return (
    <main className="flex-1 overflow-y-auto bg-[var(--bg)] p-4 lg:p-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold">
              <Sparkles className="size-5 text-[rgb(var(--acc))]" aria-hidden />
              AI 助教与数据库设置
            </h1>
            <p className="mt-1 text-sm text-[var(--faint)]">
              配置大模型 API Key 后，可在吉他入门页随时针对当前课程提问，所有问答自动保存至本地数据库
            </p>
          </div>
          {onGoLearn && (
            <button
              type="button"
              onClick={onGoLearn}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--sunken)]"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              返回吉他入门
            </button>
          )}
        </div>

        {statusBanner && (
          <div
            className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
              statusBanner.kind === 'success'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
            }`}
          >
            {statusBanner.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            ) : (
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            )}
            <span className="leading-relaxed">{statusBanner.text}</span>
          </div>
        )}

        {/* AI Provider & Key Configuration */}
        <section className={cardClass}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <KeyRound className="size-4 text-[rgb(var(--acc))]" aria-hidden />
              AI 接口配置
            </h2>
            {settings.updatedAt > 0 && (
              <span className="text-[11px] text-[var(--faint)]">
                上次保存：{new Date(settings.updatedAt).toLocaleString()}
              </span>
            )}
          </div>

          <div className="mt-4">
            <label className="mb-2 block text-xs font-semibold text-[var(--muted)]">
              选择模型服务商
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {AI_PROVIDERS.map((preset) => {
                const active = settings.provider === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSelectProvider(preset.id)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] bg-[var(--sunken)]/60 text-[var(--text)] hover:border-[var(--border2)] hover:bg-[var(--sunken)]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.label}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--faint)]">
                      {preset.defaultModel}
                    </div>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-[var(--faint)]">{currentPreset.hint}</p>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="ai-api-key"
                className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
              >
                API Key
              </label>
              <div className="relative flex items-center">
                <input
                  id="ai-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={settings.apiKey}
                  disabled={loading}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, apiKey: e.target.value }))
                  }
                  placeholder={currentPreset.placeholderKey}
                  className={`${inputClass} pr-11 font-mono`}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                  className="absolute right-2.5 rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--track)] hover:text-[var(--text)]"
                >
                  {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="ai-base-url"
                className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
              >
                Base URL
              </label>
              <input
                id="ai-base-url"
                type="url"
                value={settings.baseUrl}
                disabled={loading}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, baseUrl: e.target.value }))
                }
                placeholder={currentPreset.defaultBaseUrl}
                className={`${inputClass} font-mono text-xs`}
              />
            </div>

            <div>
              <label
                htmlFor="ai-model"
                className="mb-1.5 block text-xs font-semibold text-[var(--muted)]"
              >
                模型名称 (Model)
              </label>
              <input
                id="ai-model"
                type="text"
                value={settings.model}
                disabled={loading}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, model: e.target.value }))
                }
                placeholder={currentPreset.defaultModel}
                className={`${inputClass} font-mono text-xs`}
              />
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loading || saving || testing}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[rgb(var(--acc))] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              保存配置
            </button>
            <button
              type="button"
              disabled={loading || saving || testing || !settings.apiKey.trim()}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--track)] disabled:opacity-50"
            >
              {testing && <Loader2 className="size-4 animate-spin" aria-hidden />}
              保存并测试连接
            </button>
          </div>
        </section>

        {/* Database Status & Q&A Storage Management */}
        <section className={cardClass}>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Database className="size-4 text-[rgb(var(--acc))]" aria-hidden />
            本地数据库与问答存储
          </h2>
          <p className="mt-1 text-xs text-[var(--faint)]">
            API Key 仅保存在你的本地数据库中，不会上传至任何第三方服务器（仅在提问时直接请求你配置的模型接口）
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
              <div className="text-[11px] text-[var(--faint)]">存储引擎</div>
              <div className="mt-1 text-sm font-semibold">
                {dbInfo
                  ? dbInfo.backend === 'sqlite'
                    ? '本地 SQLite 数据库'
                    : '浏览器 IndexedDB'
                  : '检测中...'}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
              <div className="text-[11px] text-[var(--faint)]">已存问答数量</div>
              <div className="mt-1 text-sm font-semibold tabular-nums">
                {dbInfo ? `${dbInfo.qaCount} 条` : '-'}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
              <div className="text-[11px] text-[var(--faint)]">存储位置</div>
              <div
                className="mt-1 truncate font-mono text-xs text-[var(--muted)]"
                title={dbInfo?.location}
              >
                {dbInfo?.location ?? '-'}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportQa}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--track)]"
            >
              <Download className="size-3.5" aria-hidden />
              导出问答记录 (JSON)
            </button>

            {!confirmClear ? (
              <button
                type="button"
                disabled={!dbInfo || dbInfo.qaCount === 0}
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/15 disabled:opacity-40"
              >
                <Trash2 className="size-3.5" aria-hidden />
                清空全部问答
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5">
                <span className="text-xs text-rose-500">确定删除所有问答记录？</span>
                <button
                  type="button"
                  onClick={handleClearQa}
                  className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-600"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--sunken)]"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
