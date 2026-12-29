import { BookOpen, CheckCircle2, Info, PanelRightClose, Trophy } from 'lucide-react'

import { FretPositionMini, TabDirectionMini } from '@/beginner/HandDiagrams'
import type { Lesson } from '@/beginner/lessons'
import PostureReferenceCard, {
  chordPostureId,
  selectPosturesForLesson,
} from '@/beginner/PostureReferenceCard'

interface LessonGuidePanelProps {
  lesson: Lesson
  expanded: boolean
  onToggle: () => void
  /** 当前课程把位提示（如「5–8品中把位」）。 */
  positionTag?: string | null
  /** 当前课是否已通关（已掌握）。 */
  isCompleted?: boolean
  /** 实际系统自动判定通关的硬标准（与代码逻辑严格一致）。 */
  systemPassRule?: string
  /** 当前正在练的和弦名（如 'Em'），用于真人手型示范默认跟随显示。 */
  activeChordName?: string | null
  /** 本课涉及的全部和弦名（去重），用于列出分和弦实拍示范图。 */
  chordNames?: string[]
}

export default function LessonGuidePanel({
  lesson,
  expanded,
  onToggle,
  positionTag = null,
  isCompleted = false,
  systemPassRule,
  activeChordName = null,
  chordNames,
}: LessonGuidePanelProps) {
  if (!expanded) return null

  const postureItems = selectPosturesForLesson(lesson, activeChordName, chordNames)
  const postureActiveId = chordPostureId(activeChordName)

  const showTabCheat =
    lesson.module === 0 || lesson.kind === 'single_note' || lesson.kind === 'arpeggio'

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
        aria-label="本课教学说明与避坑指南"
        className="fixed inset-y-0 right-0 z-30 flex w-[380px] max-w-[92vw] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-xl lg:static lg:z-auto lg:w-[396px] lg:max-w-none lg:shadow-none xl:w-[440px]"
      >
        {/* Panel Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sunken)]/45 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
              <BookOpen className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[var(--text)]">
                本课教学 · {lesson.title}
              </h2>
              {positionTag && (
                <p className="truncate text-[11px] font-medium text-[rgb(var(--acc))]">{positionTag}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggle}
            title="收起教学侧栏"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
          >
            <PanelRightClose className="size-3.5" aria-hidden />
            <span>收起</span>
          </button>
        </div>

        {/* Always-Visible Pinned Pass Criteria Card */}
        <div
          className={`shrink-0 border-b px-4 py-2.5 text-xs sm:text-[13px] ${
            isCompleted
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-[var(--border)] bg-[rgb(var(--acc)/0.08)] text-[var(--text)]'
          }`}
        >
          <div className="flex items-start gap-2">
            {isCompleted ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden />
            ) : (
              <Trophy className="mt-0.5 size-4 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
            )}
            <div className="min-w-0 flex-1 leading-relaxed">
              <span className="font-bold">
                {isCompleted ? '本课已通关！' : '通关标准：'}
              </span>
              <span>{systemPassRule ?? lesson.guide.passCriteria}</span>
            </div>
          </div>
        </div>

        {/* Spacious All-in-One Teaching Body (no hidden tabs!) */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3.5 [scrollbar-width:thin]">
          {/* Real-photo posture gallery: first thing a beginner sees, before following along */}
          {postureItems.length > 0 && (
            <PostureReferenceCard
              items={postureItems}
              activeId={postureActiveId}
              heading="真人手型示范 · 先看清再跟弹"
            />
          )}

          {/* Section 1: Goal & Key Learning */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-[rgb(var(--acc))] sm:text-[13px]">
              1. 这节课练什么
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text)] sm:text-[13px]">
              {lesson.guide.purpose}
            </p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
              {lesson.guide.whatYouLearn.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </section>

          {/* Section 2: Actionable Steps */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-[var(--text)] sm:text-[13px]">
              2. 照着做：手型与步骤
            </h3>
            <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
              {lesson.guide.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[11px] font-bold text-[rgb(var(--acc))]">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* Section 3: Always-Visible Fret Pressing Side-View Comparison */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-3">
            <h3 className="mb-2 text-xs font-bold text-[var(--text)] sm:text-[13px]">
              3. 按品位置正误对比（防打品/闷音）
            </h3>
            <FretPositionMini />
          </section>

          {/* Section 4: Common Mistakes */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3">
            <h3 className="text-xs font-bold text-amber-600 dark:text-amber-300 sm:text-[13px]">
              4. 新手避坑自查
            </h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
              {lesson.guide.commonMistakes.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
            <p className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-2.5 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
              <strong className="font-semibold">练习目标：</strong>
              {lesson.guide.passCriteria}
            </p>
          </section>

          {/* Section 5: TAB Reading Visual Cheat Sheet */}
          {showTabCheat && (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/40 p-3">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[var(--text)] sm:text-[13px]">
                <Info className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
                看谱方向速查图
              </h3>
              <TabDirectionMini />
              <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--panel)]/70 px-2.5 py-1.5 text-xs">
                <span className="font-bold text-emerald-600 dark:text-emerald-300">推荐节奏：</span>
                <span className="text-[var(--muted)]">示范听音 → 跟弹学懂 → 循环练熟 → 稳拍验收</span>
              </div>
            </section>
          )}
        </div>
      </aside>
    </>
  )
}
