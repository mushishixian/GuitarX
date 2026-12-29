import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Info, PanelRightClose } from 'lucide-react'
import { useState } from 'react'

import { FretPositionMini } from '@/beginner/HandDiagrams'
import type { SpiderPatternDef } from '@/beginner/lessons'
import PostureReferenceCard, {
  getPostureItem,
  type PostureItem,
} from '@/beginner/PostureReferenceCard'

const SPIDER_POSTURE_ITEMS: PostureItem[] = [
  getPostureItem('left-spider'),
  getPostureItem('right-strum-pick'),
].filter((item): item is PostureItem => item !== undefined)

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

  if (!expanded) return null

  const scopeLabel = fullNeck ? '全品 1–12' : `${startFret}品起`
  const tipText = fullNeck
    ? '全指板换把：1–4 / 5–8 / 9–12 换把时左手拇指随食指同步平移，保持虎口放松，高把位品格变窄更要指尖立起。'
    : startFret === 1
      ? '1 品跨度最大、张力最高，务必降速并贴近品丝按实，手酸立即放松。'
      : `当前指序重点：${patternDef.desc} 先慢速弹干净，再逐步提速。`

  return (
    <>
      {/* Narrow-viewport backdrop */}
      <button
        type="button"
        aria-label="收起教程面板"
        onClick={onToggle}
        className="fixed inset-0 z-20 bg-black/40 backdrop-blur-[1px] lg:hidden"
      />

      <aside
        aria-label="爬格子文字教程"
        className="fixed inset-y-0 right-0 z-30 flex w-[380px] max-w-[92vw] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-xl lg:static lg:z-auto lg:w-[392px] lg:max-w-none lg:shadow-none xl:w-[432px]"
      >
        {/* Docked Panel Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sunken)]/45 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
              <BookOpen className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[var(--text)]">爬格子教学说明</h2>
              <p className="truncate text-[11px] text-[var(--faint)] tabular-nums">
                {patternDef.shortLabel} · {scopeLabel} · {subdivision === 'eighth' ? '八分' : '四分'} · {bpm} BPM
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggle}
            title="收起教程侧栏"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
          >
            <PanelRightClose className="size-3.5" aria-hidden />
            <span>收起</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 [scrollbar-width:thin]">
          {/* Context Tip */}
          <div className="flex items-start gap-2 rounded-xl border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.08)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text)] sm:text-[13px]">
            <Info className="mt-0.5 size-4 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
            <span>{tipText}</span>
          </div>

          {/* Real-photo posture gallery: left-hand spider fingers + right-hand pick grip */}
          {SPIDER_POSTURE_ITEMS.length > 0 && (
            <PostureReferenceCard
              items={SPIDER_POSTURE_ITEMS}
              heading="真人手型示范 · 先看清再跟弹"
            />
          )}

          {/* Side-view Fret Position Comparison */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-3">
            <h3 className="mb-2 text-xs font-bold text-[var(--text)] sm:text-[13px]">按品位置正误对比（防打品/闷音）</h3>
            <FretPositionMini />
          </div>

          {/* Free Crawl Mode */}
          <div className="rounded-xl border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.06)] p-3">
            <h3 className="text-xs font-bold text-[var(--text)]">自由爬模式怎么用</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
              <li>
                <strong className="font-semibold text-[var(--text)]">什么时候用：</strong>
                适合热身或全品 1–12 随心所欲爬格子，不锁固定顺序、不强制跟拍点。
              </li>
              <li>
                <strong className="font-semibold text-[var(--text)]">怎么看反馈：</strong>
                顶部实时显示推断的弦品、音准偏差{' '}
                <span className="font-semibold text-emerald-600 dark:text-emerald-300">±Xc（≤10c 绿</span>
                {' / '}
                <span className="font-semibold text-amber-600 dark:text-amber-300">≤25c 黄</span>
                {' / '}
                <span className="font-semibold text-orange-600 dark:text-orange-300">&gt;25c 红）</span> 与实测 ~BPM；指板实时标出干净（绿）/ 打品·串弦（黄）/ 闷音（橙红）。
              </li>
              <li>
                <strong className="font-semibold text-[var(--text)]">准确度提示：</strong>
                系统已用低音防八度跳音 + 全局轨迹优化（Viterbi）来推断等音异弦；如要 100% 精准锁定某格打品死角，切回固定 4 品把位或「跟弹体检 / 稳拍评估」即可。
              </li>
            </ul>
          </div>

          {/* Section 1 */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-[rgb(var(--acc))]">
              1. 左手按弦与保留指（防打品/闷音）
            </h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
              <li>拇指抵琴颈背面中线偏下，掌心留出空隙不贴死琴颈；</li>
              <li>
                指尖垂直立起，贴品格右端，
                <strong className="font-semibold text-[var(--text)]">紧贴靠琴体一侧品丝内侧</strong>
                按实（不要按在品格正中或偏左靠琴头）；
              </li>
              <li>
                <strong className="font-semibold text-[var(--text)]">保留指原则</strong>
                ：上行 1→2→3→4 时先落的手指尽量留着不乱翘，4指（小指）贴近指板待命；换弦时逐指平移。
              </li>
            </ul>
          </div>

          {/* Section 2 */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-[var(--text)]">2. 右手交替与护弦止音（防串弦）</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
              <li>
                拨片用<strong className="font-semibold text-[var(--text)]">下-上交替拨弦（↓ ↑）</strong>
                ，指弹用 <strong className="font-semibold text-[var(--text)]">i-m（食指-中指）交替</strong>
                ，避免单指连拨到底；
              </li>
              <li>
                换到高音弦时，右手掌根轻靠已弹过的低音弦（6/5/4 弦）及时止音，消除空弦余音串响；
              </li>
              <li>追求每颗音力度均匀、时值饱满，不抢拍不拖拍。</li>
            </ul>
          </div>

          {/* Section 3 */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-emerald-600 dark:text-emerald-300">
              3. 每天 5 分钟高效流程
            </h3>
            <ol className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  1
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">跟弹体检</strong>
                  ：先不赶速度，慢速弹完一轮确认零闷音、零打品；
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  2
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">稳拍评估</strong>
                  ：60–72 BPM 四分音符起步，干净率 ≥ 85% 且评分 ≥ 80 再每次 +5 BPM；
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                  3
                </span>
                <span>
                  <strong className="font-semibold text-[var(--text)]">薄弱区精修</strong>
                  ：在「今日回顾与评估」看热力图标黄/标红的弦或指，一键循环单练。
                </span>
              </li>
            </ol>
            <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>每日 3 轮：5品热身 → 全品/弱指强化 → 薄弱弦单练；稳拍 ≥ 80分 且干净率 ≥ 85% 再提速。</span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--muted)]">
              专项强化有明确验收标准（默认连续 2 轮达标即过关：同时满足分数、干净率及打品/闷音等硬指标，详见报告卡片与练习台目标条）；关闭报告后可在「练习台 → 上次报告」或「今日回顾与评估」随时查看当天每轮记录。
            </p>
          </div>

          {/* Collapsible Troubleshooting */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/40">
            <button
              type="button"
              onClick={() => setShowTroubleshooting((v) => !v)}
              aria-expanded={showTroubleshooting}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--sunken)]/70"
            >
              <span className="flex items-center gap-1.5">
                <Info className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
                杂音排查与指序选型速查
              </span>
              {showTroubleshooting ? (
                <ChevronUp className="size-3.5 text-[var(--faint)]" aria-hidden />
              ) : (
                <ChevronDown className="size-3.5 text-[var(--faint)]" aria-hidden />
              )}
            </button>
            {showTroubleshooting && (
              <div className="space-y-1.5 border-t border-[var(--border)] p-2.5 text-[11px]">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 px-2.5 py-1.5">
                  <span className="block font-bold text-amber-600 dark:text-amber-300">打品滋滋声</span>
                  <span className="text-[var(--muted)]">
                    手指太偏左靠琴头或按压力不足 → 往品格右端贴近靠琴体一侧品丝内侧、指尖立直再试。
                  </span>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 px-2.5 py-1.5">
                  <span className="block font-bold text-orange-600 dark:text-orange-300">闷音不响</span>
                  <span className="text-[var(--muted)]">
                    指腹压到邻弦或没按到底 → 抬高指节弧度，先在 5 品找到省力发力点。
                  </span>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 px-2.5 py-1.5">
                  <span className="block font-bold text-amber-600 dark:text-amber-300">串弦余音</span>
                  <span className="text-[var(--muted)]">
                    前一根弦未止音 → 右手掌根轻贴低音弦护弦，慢速练习换弦止音。
                  </span>
                </div>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 px-2.5 py-1.5">
                  <span className="block font-bold text-[var(--text)]">怎么选指序与品位</span>
                  <span className="text-[var(--muted)]">
                    新手先「5品 + 1-2-3-4上行」；熟练后换「1品」拉跨度、「1-4-2-3 / 1-2-4-3」练小指无名指、「全品 1–12」练全指板换把。
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  )
}
