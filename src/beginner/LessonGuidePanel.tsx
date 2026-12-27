import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Info } from 'lucide-react'
import { useState } from 'react'

import type { Lesson } from '@/beginner/lessons'

interface LessonGuidePanelProps {
  lesson: Lesson
  expanded: boolean
  onToggle: () => void
}

export default function LessonGuidePanel({
  lesson,
  expanded,
  onToggle,
}: LessonGuidePanelProps) {
  const [showLegend, setShowLegend] = useState(lesson.module === 0)

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border2)] bg-[var(--panel)] px-3.5 py-2 text-left text-xs transition-colors hover:border-[rgb(var(--acc)/0.5)] hover:bg-[var(--sunken)]/60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <BookOpen className="size-4 shrink-0 text-[rgb(var(--acc))]" aria-hidden />
          <span className="shrink-0 font-semibold text-[var(--text)]">本课教学：</span>
          <span className="truncate text-[var(--muted)]">{lesson.guide.purpose}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 font-medium text-[rgb(var(--acc))]">
          <span>展开教学</span>
          <ChevronDown className="size-3.5" aria-hidden />
        </span>
      </button>
    )
  }

  return (
    <section className="rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
            <BookOpen className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[var(--text)]">
              课前教学 · {lesson.title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLegend((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
              showLegend
                ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))]'
                : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Info className="size-3.5" aria-hidden />
            看谱/指号图解
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
          >
            <span>收起教学</span>
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {/* 3-Column Teaching Grid */}
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {/* Column 1: Purpose & What You Learn */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <h3 className="text-xs font-bold text-[rgb(var(--acc))]">1. 这节课干什么 / 学什么</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text)]">{lesson.guide.purpose}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
            {lesson.guide.whatYouLearn.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>

        {/* Column 2: Step-by-step */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <h3 className="text-xs font-bold text-[var(--text)]">2. 照着做：手型与步骤</h3>
          <ol className="mt-2 space-y-2 text-[11px] leading-relaxed text-[var(--muted)]">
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

        {/* Column 3: Common mistakes & Pass criteria */}
        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-3">
          <div>
            <h3 className="text-xs font-bold text-amber-600 dark:text-amber-300">3. 新手避坑自查</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--muted)]">
              {lesson.guide.commonMistakes.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
          <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <strong className="font-semibold">过关标准：</strong>
              {lesson.guide.passCriteria}
            </span>
          </div>
        </div>
      </div>

      {/* Beginner Visual Cheat Sheet */}
      {showLegend && (
        <div className="mt-3 grid gap-2 border-t border-[var(--border)] pt-3 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[var(--text)]">六线谱方向</span>
            <span className="text-[var(--muted)]">最上面=1弦(最细)，最下面=6弦(最粗)；数字=品位，0=空弦</span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-sky-600 dark:text-sky-300">左手指号（按弦）</span>
            <span className="text-[var(--muted)]">1食指 · 2中指 · 3无名指 · 4小指（贴近品丝右侧按实）</span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-[rgb(var(--acc))]">右手指号（拨弦）</span>
            <span className="text-[var(--muted)]">p拇指(6/5/4弦) · i食指(3弦) · m中指(2弦) · a无名指(1弦)</span>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 px-2.5 py-2">
            <span className="block font-bold text-emerald-600 dark:text-emerald-300">推荐练习节奏</span>
            <span className="text-[var(--muted)]">① 示范听音 → ② 跟弹学懂 → ③ 开启循环练熟 → ④ 稳拍验收</span>
          </div>
        </div>
      )}
    </section>
  )
}
