import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Info } from 'lucide-react'
import { useState } from 'react'

import type { SpiderPatternDef } from '@/beginner/lessons'

interface SpiderGuidePanelProps {
  patternDef: SpiderPatternDef
  startFret: number
  fullNeck: boolean
  subdivision: 'quarter' | 'eighth'
  bpm: number
  expanded: boolean
  onToggle: () => void
}

export default function SpiderGuidePanel({
  patternDef,
  startFret,
  fullNeck,
  subdivision,
  bpm,
  expanded,
  onToggle,
}: SpiderGuidePanelProps) {
  const [showTroubleshooting, setShowTroubleshooting] = useState(false)

  const scopeLabel = fullNeck ? '全品 1–12' : `${startFret}品起`

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border2)] bg-[var(--panel)] px-3.5 py-2 text-left text-xs transition-colors hover:border-[rgb(var(--acc)/0.5)] hover:bg-[var(--sunken)]/60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <BookOpen className="size-4 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
          <span className="shrink-0 font-semibold text-[var(--text)]">
            爬格子教程 · {patternDef.shortLabel}（{scopeLabel}）
          </span>
          <span className="truncate text-[var(--muted)]">{patternDef.desc}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 font-medium text-[rgb(var(--acc))]">
          <span>展开教程</span>
          <ChevronDown className="size-3.5" aria-hidden />
        </span>
      </button>
    )
  }

  const tipText = fullNeck
    ? '全指板换把：1–4 / 5–8 / 9–12 换把时左手拇指随食指同步平移，保持虎口放松，高把位品格变窄更要指尖立起。'
    : !fullNeck && startFret === 1
      ? '1 品跨度最大、张力最高，务必降速并贴近品丝按实，手酸立即放松。'
      : `当前指序重点：${patternDef.desc} 先慢速弹干净，再逐步提速。`

  return (
    <section className="rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
            <BookOpen className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">
              爬格子文字教程 · 当前：{patternDef.shortLabel}（{scopeLabel} ·{' '}
              {subdivision === 'eighth' ? '八分' : '四分'} · {bpm} BPM）
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTroubleshooting((v) => !v)}
            aria-expanded={showTroubleshooting}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
              showTroubleshooting
                ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))]'
                : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Info className="size-3.5" aria-hidden />
            杂音排查与选型速查
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
          >
            <span>收起教程</span>
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-start gap-1.5 rounded-lg border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.08)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text)]">
        <Info className="mt-0.5 size-3.5 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
        <span>{tipText}</span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <h3 className="text-xs font-bold text-[rgb(var(--acc))]">
            1. 左手按弦与保留指（防打品/闷音）
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
            <li>拇指抵琴颈背面中线偏下，掌心留出空隙不贴死琴颈；</li>
            <li>
              指尖垂直立起，紧贴品丝<strong className="font-semibold text-[var(--text)]">靠琴体一侧</strong>
              按实（不要按在品格正中或偏左）；
            </li>
            <li>
              <strong className="font-semibold text-[var(--text)]">保留指原则</strong>：上行 1→2→3→4
              时先落的手指尽量留着不乱翘，4指（小指）贴近指板随时待命；换弦时逐指平移。
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <h3 className="text-xs font-bold text-[var(--text)]">2. 右手交替与护弦止音（防串弦）</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
            <li>
              拨片用<strong className="font-semibold text-[var(--text)]">下-上交替拨弦（↓ ↑）</strong>
              ，指弹用 <strong className="font-semibold text-[var(--text)]">i-m（食指-中指）交替</strong>
              ，严禁单指连拨到底；
            </li>
            <li>
              换到高音弦时，右手掌根轻靠已弹过的低音弦（6/5/4 弦）及时止音，避免空弦余音串响；
            </li>
            <li>追求每颗音力度均匀、时值饱满，不抢拍不拖拍。</li>
          </ul>
        </div>

        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <div>
            <h3 className="text-xs font-bold text-emerald-600 dark:text-emerald-300">
              3. 每天怎么练最有效（5 分钟流程）
            </h3>
            <ol className="mt-2 space-y-2 text-[11px] leading-relaxed text-[var(--muted)]">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  1
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">第 1 步（跟弹体检）</strong>
                  ：先不赶速度，慢速弹完一轮确认零闷音、零打品；
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  2
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">第 2 步（稳拍评估）</strong>
                  ：60–72 BPM 四分音符起步，干净率 ≥ 85% 且评分 ≥ 80 再每次 +5 BPM；
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  3
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">第 3 步（薄弱区精修）</strong>
                  ：看评估热力图标黄/标红的弦或指，点「单练/强化」循环攻克；
                </span>
              </li>
            </ol>
          </div>
          <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>建议每日 3 轮：5品热身 → 全品/弱指强化 → 薄弱弦单练；稳拍 ≥ 80分 且 干净率 ≥ 85% 再提速。</span>
          </div>
        </div>
      </div>

      {showTroubleshooting && (
        <div className="mt-3 grid gap-2 border-t border-[var(--border)] pt-3 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[var(--text)]">打品滋滋声</span>
            <span className="text-[var(--muted)]">
              手指太偏左或按压力不足 → 向右贴近品丝、指尖立直再试。
            </span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[var(--text)]">闷音不响</span>
            <span className="text-[var(--muted)]">
              指腹压到邻弦或没按到底 → 抬高指节弧度，先在 5 品找到省力发力点。
            </span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[var(--text)]">串弦余音</span>
            <span className="text-[var(--muted)]">
              前一根弦未止音 → 右手掌根轻贴低音弦护弦，慢速练习换弦止音。
            </span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[var(--text)]">怎么选指序与品位</span>
            <span className="text-[var(--muted)]">
              新手先从「5品 + 1-2-3-4上行」起步；熟练后换「1品」拉跨度、「1-4-2-3/1-2-4-3」练小指与无名指、「全品 1–12」练全指板换把。
            </span>
          </div>
        </div>
      )}
    </section>
  )
}
