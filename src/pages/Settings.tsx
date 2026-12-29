import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MapPin,
  MessagesSquare,
  Mic,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { listAudioInputs, type AudioInputDevice } from '@/audio/input'
import {
  clearDefaultInputDevice,
  loadAudioPrefs,
  saveDefaultInputDevice,
} from '@/beginner/storage'
import AppSelect from '@/components/AppSelect'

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
  'rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-sm'

const inputClass =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2 text-sm text-[var(--text)] placeholder:text-[var(--faint)] transition-shadow focus:border-[rgb(var(--acc)/0.75)] focus:outline-none focus:ring-2 focus:ring-[rgb(var(--acc)/0.16)]'

const iconBadgeClass =
  'flex size-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]' 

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
  const [micDevices, setMicDevices] = useState<AudioInputDevice[]>([])
  const [defaultMicId, setDefaultMicId] = useState(() => loadAudioPrefs().defaultDeviceId)
  const [defaultMicLabel, setDefaultMicLabel] = useState(
    () => loadAudioPrefs().defaultDeviceLabel,
  )
  const [micSelection, setMicSelection] = useState(() => loadAudioPrefs().defaultDeviceId)
  const [micError, setMicError] = useState<string | null>(null)
  const [micBusy, setMicBusy] = useState(false)

  const refreshMicDevices = useCallback(async () => {
    try {
      setMicDevices(await listAudioInputs())
    } catch {
      setMicDevices([])
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    listAudioInputs()
      .then((d) => {
        if (!cancelled) setMicDevices(d)
      })
      .catch(() => {
        if (!cancelled) setMicDevices([])
      })
    const onDeviceChange = () => void refreshMicDevices()
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    return () => {
      cancelled = true
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
    }
  }, [refreshMicDevices])

  const handleDetectMicPermission = async () => {
    setMicBusy(true)
    setMicError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((t) => t.stop())
      await refreshMicDevices()
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '麦克风权限检测失败')
    } finally {
      setMicBusy(false)
    }
  }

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
  const defaultMicMissing = Boolean(
    defaultMicId && !micDevices.some((d) => d.deviceId === defaultMicId),
  )
  const micLabelsMissing =
    micDevices.length === 0 || micDevices.every((d) => !d.label)
  const micSelectionLabel = (() => {
    const idx = micDevices.findIndex((d) => d.deviceId === micSelection)
    if (idx >= 0) return micDevices[idx]?.label || `音频输入 ${idx + 1}`
    if (micSelection && micSelection === defaultMicId) {
      return defaultMicLabel || '默认麦克风'
    }
    return ''
  })()
  const defaultMicStatus = !defaultMicId
    ? '未设置'
    : defaultMicMissing
      ? '未检测到（使用时将直接报错）'
      : '已连接'
  const aiConfigured = settings.apiKey.trim().length > 0
  const micSummaryStatus = !defaultMicId
    ? '未设置'
    : defaultMicMissing
      ? '未连接'
      : '已连接'
  const dbBackendLabel = !dbInfo
    ? '检测中…'
    : dbInfo.backend === 'rust-sqlite'
      ? 'Rust SQLite'
      : dbInfo.backend === 'sqlite'
        ? '本地 SQLite'
        : '浏览器 IndexedDB'

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden max-lg:overflow-y-auto bg-[var(--bg)] px-4 py-3 lg:px-6 lg:py-4">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 max-lg:min-h-min">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-lg font-bold leading-tight">
              <Sparkles className="size-5 text-[rgb(var(--acc))]" aria-hidden />
              AI 助教与数据库设置
            </h1>
            <p className="mt-0.5 text-xs leading-snug text-[var(--faint)]">
              配置大模型 API Key 后，可在吉他入门页随时针对当前课程提问，所有问答自动保存至本地数据库
            </p>
          </div>
          {onGoLearn && (
            <button
              type="button"
              onClick={onGoLearn}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:bg-[var(--sunken)]"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              返回吉他入门
            </button>
          )}
        </div>

        <div className="grid shrink-0 gap-2.5 sm:grid-cols-3" aria-label="系统健康概览">
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 shadow-sm">
            <span className={iconBadgeClass}>
              <KeyRound className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--faint)]">AI 助教</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                <span
                  className={`size-1.5 shrink-0 rounded-full ${
                    aiConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  aria-hidden
                />
                <span className="truncate">{aiConfigured ? '已填 Key' : '待配置'}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 shadow-sm">
            <span className={iconBadgeClass}>
              <Mic className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--faint)]">默认麦克风</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                <span
                  className={`size-1.5 shrink-0 rounded-full ${
                    !defaultMicId
                      ? 'bg-[var(--ghost)]'
                      : defaultMicMissing
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                  }`}
                  aria-hidden
                />
                <span className="truncate">{micSummaryStatus}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 shadow-sm">
            <span className={iconBadgeClass}>
              <Database className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--faint)]">本地数据库引擎</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                <span
                  className={`size-1.5 shrink-0 rounded-full ${
                    dbInfo ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'
                  }`}
                  aria-hidden
                />
                <span className="truncate tabular-nums">
                  {dbInfo ? `${dbBackendLabel} · ${dbInfo.qaCount} 条` : dbBackendLabel}
                </span>
              </div>
            </div>
          </div>
        </div>

        {statusBanner && (
          <div
            className={`flex shrink-0 items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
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

        <div className="grid min-h-0 flex-1 items-stretch gap-4 max-lg:min-h-min lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          {/* AI Provider & Key Configuration */}
          <section className={`${cardClass} flex flex-col justify-between p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className={iconBadgeClass}>
                  <KeyRound className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold leading-tight">AI 接口配置</h2>
                  <p className="mt-0.5 text-xs text-[var(--faint)]">
                    选择服务商并填写密钥，保存后即可在入门页随时提问
                  </p>
                </div>
              </div>
              {settings.updatedAt > 0 && (
                <span className="text-[11px] tabular-nums text-[var(--faint)]">
                  上次保存：{new Date(settings.updatedAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="mt-3">
              <label className="mb-1.5 block text-xs font-semibold text-[var(--muted)]">
                选择模型服务商
              </label>
              <div className="grid grid-cols-3 gap-2">
                {AI_PROVIDERS.map((preset) => {
                  const active = settings.provider === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={loading}
                      aria-pressed={active}
                      title={`${preset.label} · ${preset.defaultModel}`}
                      onClick={() => handleSelectProvider(preset.id)}
                      className={`relative rounded-xl border px-2.5 py-2 pr-6 text-left transition-all duration-150 ${
                        active
                          ? 'border-[rgb(var(--acc)/0.55)] bg-[rgb(var(--acc)/0.08)] text-[rgb(var(--acc))] ring-2 ring-[rgb(var(--acc)/0.16)]'
                          : 'border-[var(--border)] bg-[var(--sunken)]/60 text-[var(--text)] hover:-translate-y-px hover:border-[rgb(var(--acc)/0.35)] hover:bg-[var(--sunken)]'
                      }`}
                    >
                      {active && (
                        <span
                          className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-[rgb(var(--acc))] text-white"
                          aria-hidden
                        >
                          <Check className="size-2.5" />
                        </span>
                      )}
                      <div className="truncate text-xs font-semibold leading-tight">
                        {preset.label}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] leading-tight text-[var(--faint)]">
                        {preset.defaultModel}
                      </div>
                    </button>
                  )
                })}
              </div>
              <p className="mt-1.5 text-xs leading-snug text-[var(--faint)]">
                {currentPreset.hint}
              </p>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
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

              <div className="min-w-0">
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

              <div className="min-w-0">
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

            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={loading || saving || testing}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[rgb(var(--acc))] px-5 py-2 text-sm font-semibold text-white shadow-sm ring-1 ring-[rgb(var(--acc)/0.35)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--acc)/0.4)] disabled:opacity-50"
              >
                {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                保存配置
              </button>
              <button
                type="button"
                disabled={loading || saving || testing || !settings.apiKey.trim()}
                onClick={handleTest}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--border2)] hover:bg-[var(--track)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--acc)/0.25)] disabled:opacity-50"
              >
                {testing && <Loader2 className="size-4 animate-spin" aria-hidden />}
                保存并测试连接
              </button>
            </div>
          </section>

          {/* Right column: default microphone + database storage */}
          <div className="flex min-h-0 flex-col gap-3">
            {/* Default Microphone */}
            <section className={`${cardClass} shrink-0 p-4`}>
              <div className="flex items-center gap-3">
                <span className={iconBadgeClass}>
                  <Mic className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold leading-tight">默认麦克风设置</h2>
                  <p className="mt-0.5 text-xs leading-snug text-[var(--faint)]">
                    设为固定默认后，每次进入调音器、入门或爬格子都会优先使用它；找不到时直接报错，不会静默回退到系统默认，也不会抹掉你的选择。临时切换其他设备不会覆盖这里的默认设置。
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[var(--faint)]">
                    当前固定默认
                  </div>
                  <div className="mt-0.5 truncate text-sm font-semibold leading-tight text-[var(--text)]">
                    {defaultMicId ? defaultMicLabel || '默认麦克风' : '未设置'}
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    !defaultMicId
                      ? 'border-[var(--border)] bg-[var(--panel)] text-[var(--faint)]'
                      : defaultMicMissing
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      !defaultMicId
                        ? 'bg-[var(--ghost)]'
                        : defaultMicMissing
                          ? 'bg-rose-500'
                          : 'animate-pulse bg-emerald-500'
                    }`}
                    aria-hidden
                  />
                  {defaultMicStatus}
                </span>
              </div>

              {micError && (
                <p className="mt-2 rounded-lg bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500">
                  {micError}
                </p>
              )}

              {micLabelsMissing && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 px-3 py-1.5 text-xs text-[var(--muted)]">
                  <span>系统尚未授予麦克风权限，设备可能没有名称。</span>
                  <button
                    type="button"
                    disabled={micBusy}
                    onClick={() => void handleDetectMicPermission()}
                    className="rounded-lg bg-[rgb(var(--acc))] px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {micBusy ? '检测中…' : '点击检测权限并刷新'}
                  </button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="min-w-48 flex-1">
                  <AppSelect
                    value={micSelection}
                    options={[
                      ...(defaultMicMissing
                        ? [
                            {
                              value: defaultMicId,
                              label: `${defaultMicLabel || '默认麦克风'}（未连接）`,
                              description: '已设为固定默认麦克风',
                              disabled: false,
                            },
                          ]
                        : []),
                      ...micDevices.map((d, i) => ({
                        value: d.deviceId,
                        label: d.label || `音频输入 ${i + 1}`,
                        description:
                          d.deviceId === defaultMicId ? '已设为固定默认麦克风' : undefined,
                      })),
                    ]}
                    onChange={(v) => setMicSelection(v)}
                    placeholder="请选择麦克风"
                    ariaLabel="麦克风设备"
                    size="md"
                    className="w-full"
                  />
                </div>
                <button
                  type="button"
                  disabled={!micSelection || micBusy}
                  onClick={() => {
                    if (!micSelection) return
                    const label = micSelectionLabel || '音频输入'
                    setDefaultMicId(micSelection)
                    setDefaultMicLabel(label)
                    saveDefaultInputDevice(micSelection, label)
                  }}
                  className="rounded-xl bg-[rgb(var(--acc))] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  设为默认
                </button>
                <button
                  type="button"
                  disabled={!defaultMicId}
                  onClick={() => {
                    setDefaultMicId('')
                    setDefaultMicLabel('')
                    setMicSelection('')
                    clearDefaultInputDevice()
                  }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--track)] disabled:opacity-50"
                >
                  取消默认
                </button>
                <button
                  type="button"
                  onClick={() => void refreshMicDevices()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--track)]"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  刷新设备
                </button>
              </div>
            </section>

            {/* Database Status & Q&A Storage Management */}
            <section className={`${cardClass} flex flex-1 flex-col justify-between p-4`}>
              <div className="flex items-center gap-3">
                <span className={iconBadgeClass}>
                  <Database className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold leading-tight">本地数据库与问答存储</h2>
                  <p className="mt-0.5 text-xs leading-snug text-[var(--faint)]">
                    API Key 仅保存在你的本地数据库中，不会上传至任何第三方服务器（仅在提问时直接请求你配置的模型接口）
                  </p>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--faint)]">
                    <Database className="size-3.5" aria-hidden />
                    存储引擎
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold leading-snug text-[var(--text)]">
                    {dbInfo
                      ? dbInfo.backend === 'rust-sqlite'
                        ? 'Rust 本地 SQLite (rusqlite)'
                        : dbInfo.backend === 'sqlite'
                          ? '本地 SQLite 数据库'
                          : '浏览器 IndexedDB'
                      : '检测中...'}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--faint)]">
                    <MessagesSquare className="size-3.5" aria-hidden />
                    已存问答数量
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                    {dbInfo ? `${dbInfo.qaCount} 条` : '-'}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--faint)]">
                    <Activity className="size-3.5" aria-hidden />
                    爬格子报告条数
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                    {dbInfo ? `${dbInfo.spiderRunCount ?? 0} 条` : '-'}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--faint)]">
                    <MapPin className="size-3.5" aria-hidden />
                    存储位置
                  </div>
                  <div
                    className="mt-1 truncate font-mono text-xs text-[var(--muted)]"
                    title={dbInfo?.location}
                  >
                    {dbInfo?.location ?? '-'}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={handleExportQa}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--track)]"
                >
                  <Download className="size-3.5" aria-hidden />
                  导出问答记录 (JSON)
                </button>

                <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">
                  {!confirmClear ? (
                    <button
                      type="button"
                      disabled={!dbInfo || dbInfo.qaCount === 0}
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-500 transition-colors hover:bg-rose-500/15 disabled:opacity-40"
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
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  )
}
