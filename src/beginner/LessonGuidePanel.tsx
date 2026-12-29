import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Hand, Info, ListChecks, PanelRightClose, Trophy } from 'lucide-react'
import { useState } from 'react'

import { HandGuideStrip, TabDirectionMini, type RightHandMode } from '@/beginner/HandDiagrams'
import { OPEN_CHORDS, leftFingerFor, type Lesson } from '@/beginner/lessons'

interface LessonGuidePanelProps {
  lesson: Lesson
  expanded: boolean
  onToggle: () => void
  /** 当前正要弹的音对应的左手指（1-4），实时脉冲高亮。 */
  highlightLeftFinger?: number | null
  /** 当前正要弹的音对应的右手指（p/i/m/a），实时脉冲高亮。 */
  highlightRightFinger?: string | null
  /** 当前应按住不抬的左手指（保留指），琥珀圈「留」高亮。 */
  keepLeftFingers?: number[] | null
  /** 当前课程把位提示（如「5–8品中把位」）。 */
  positionTag?: string | null
  /** 当前课是否已通关（已掌握）。 */
  isCompleted?: boolean
  /** 实际系统自动判定通关的硬标准（与代码逻辑严格一致）。 */
  systemPassRule?: string
  /** 外部请求切到指定 tab（如点顶部通关提示直达步骤页）。 */
  initialTab?: 'hands' | 'steps'
}

export default function LessonGuidePanel({
  lesson,
  expanded,
  onToggle,
  highlightLeftFinger = null,
  highlightRightFinger = null,
  keepLeftFingers = null,
  positionTag = null,
  isCompleted = false,
  systemPassRule,
  initialTab = 'hands',
}: LessonGuidePanelProps) {
  const [tab, setTab] = useState<'hands' | 'steps'>(initialTab)
  const [showLegend, setShowLegend] = useState(lesson.module === 0)

  const rightMode: RightHandMode =
    lesson.kind === 'strum' || lesson.kind === 'chord_switch'
      ? 'strum'
      : lesson.evalKind === 'spider'
        ? 'pick'
        : 'fingerstyle'

  // Derive this lesson's active fingers (undefined = show all at full brightness).
  const activeLeftFingers = (() => {
    const set = new Set<number>()
    const chordNames: string[] = [
      ...(lesson.chordNames ?? []),
      ...(lesson.switchPair ?? []),
      ...(lesson.progression ?? []),
    ]
    chordNames.forEach((name) => {
      OPEN_CHORDS.find((c) => c.name === name)?.fingers.forEach((f) => {
        if (f !== null) set.add(f)
      })
    })
    if (lesson.notes) {
      lesson.notes.forEach((note) => {
        const lf = leftFingerFor(note, lesson.notes ?? [])
        if (lf !== null && lf >= 1 && lf <= 4) set.add(lf)
      })
      lesson.notes.forEach((note) => {
        if (note.chordName) {
          OPEN_CHORDS.find((c) => c.name === note.chordName)?.fingers.forEach((f) => {
            if (f !== null) set.add(f)
          })
        }
      })
    }
    return set.size > 0 ? [...set].sort((a, b) => a - b) : undefined
  })()

  const activeRightFingers = (() => {
    if (!lesson.notes) return undefined
    const allowed = new Set(['p', 'i', 'm', 'a'])
    const set = new Set<string>()
    lesson.notes.forEach((note) => {
      if (note.finger && allowed.has(note.finger)) set.add(note.finger)
    })
    return set.size > 0 ? [...set] : undefined
  })()

  if (!expanded) return null

  return (
    <>
      {/* Narrow-viewport backdrop */}
      <button
        type="button"
        aria-label="收起教学面板"
        onClick={onToggle}
        className="fixed inset-0 z-20 bg-black/40 backdrop-blur-[1px] lg:hidden"
      />

      <aside
        aria-label="课前教学与左右手示意图"
        className="fixed inset-y-0 right-0 z-30 flex w-[352px] max-w-[92vw] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-xl lg:static lg:z-auto lg:w-[356px] lg:max-w-none lg:shadow-none xl:w-[388px]"
      >
        {/* Docked Panel Header + 2-Tab Switcher (zero long scroll!) */}
        <div className="shrink-0 space-y-2 border-b border-[var(--border)] bg-[var(--sunken)]/45 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
                <BookOpen className="size-3.5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-xs font-bold text-[var(--text)]">
                  {lesson.title}
                </h2>
                {positionTag && (
                  <p className="truncate text-[10px] font-medium text-[rgb(var(--acc))]">{positionTag}</p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onToggle}
              title="收起教学侧栏"
              className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
            >
              <PanelRightClose className="size-3.5" aria-hidden />
              <span>收起</span>
            </button>
          </div>

          {/* 2-Tab Switcher: Hand Diagrams vs Steps & Tips */}
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)]/70 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('hands')}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1 font-semibold transition-colors ${
                tab === 'hands'
                  ? 'bg-[rgb(var(--acc))] text-white shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Hand className="size-3.5" aria-hidden />
              手型示意
            </button>
            <button
              type="button"
              onClick={() => setTab('steps')}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1 font-semibold transition-colors ${
                tab === 'steps'
                  ? 'bg-[rgb(var(--acc))] text-white shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <ListChecks className="size-3.5" aria-hidden />
              步骤与避坑
            </button>
          </div>
        </div>

        {/* Always-Visible Pinned Pass Criteria Card (never buried at bottom!) */}
        <div
          className={`shrink-0 border-b px-3 py-2 text-xs ${
            isCompleted
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-[var(--border)] bg-[rgb(var(--acc)/0.07)] text-[var(--text)]'
          }`}
        >
          <div className="flex items-start gap-1.5">
            {isCompleted ? (
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" aria-hidden />
            ) : (
              <Trophy className="mt-0.5 size-3.5 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
            )}
            <div className="min-w-0 flex-1 leading-snug">
              <span className="font-bold">
                {isCompleted ? '本课已通关！' : '通关标准：'}
              </span>
              <span className="text-[11px]">{systemPassRule ?? lesson.guide.passCriteria}</span>
            </div>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-2.5 [scrollbar-width:thin]">
          {tab === 'hands' ? (
            <HandGuideStrip
              compact
              collapsibleFretMini
              mode={rightMode}
              activeLeftFingers={activeLeftFingers}
              activeRightFingers={activeRightFingers}
              highlightLeftFinger={highlightLeftFinger}
              highlightRightFinger={highlightRightFinger}
              keepLeftFingers={keepLeftFingers}
            />
          ) : (
            <div className="space-y-2">
              {/* Section 1 */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-2.5">
                <h3 className="text-xs font-bold text-[rgb(var(--acc))]">1. 这节课干什么 / 学什么</h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text)]">{lesson.guide.purpose}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-[var(--muted)]">
                  {lesson.guide.whatYouLearn.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              {/* Section 2 */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-2.5">
                <h3 className="text-xs font-bold text-[var(--text)]">2. 照着做：手型与步骤</h3>
                <ol className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--muted)]">
                  {lesson.guide.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Section 3 */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-2.5">
                <h3 className="text-xs font-bold text-amber-600 dark:text-amber-300">3. 新手避坑自查</h3>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-[var(--muted)]">
                  {lesson.guide.commonMistakes.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
                <p className="mt-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-2 py-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                  <strong className="font-semibold">练习目标：</strong>
                  {lesson.guide.passCriteria}
                </p>
              </div>

              {/* Collapsible Visual Cheat Sheet */}
              <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/40">
                <button
                  type="button"
                  onClick={() => setShowLegend((v) => !v)}
                  aria-expanded={showLegend}
                  className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--text)] hover:bg-[var(--sunken)]/70"
                >
                  <span className="flex items-center gap-1.5">
                    <Info className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
                    看谱方向速查图
                  </span>
                  {showLegend ? (
                    <ChevronUp className="size-3.5 text-[var(--faint)]" aria-hidden />
                  ) : (
                    <ChevronDown className="size-3.5 text-[var(--faint)]" aria-hidden />
                  )}
                </button>
                {showLegend && (
                  <div className="space-y-1.5 border-t border-[var(--border)] p-2 text-xs">
                    <TabDirectionMini />
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/70 px-2 py-1 text-[11px]">
                      <span className="font-bold text-emerald-600 dark:text-emerald-300">推荐节奏：</span>
                      <span className="text-[var(--muted)]">示范听音 → 跟弹学懂 → 循环练熟 → 稳拍验收</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
