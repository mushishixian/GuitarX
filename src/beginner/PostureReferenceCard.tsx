import { Camera, Check, X, ZoomIn } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import type { Lesson } from '@/beginner/lessons'

export type PostureId =
  | 'chord-em'
  | 'chord-am'
  | 'chord-c'
  | 'chord-g'
  | 'chord-d'
  | 'chord-dm'
  | 'left-spider'
  | 'right-pima'
  | 'right-strum-pick'

export interface PostureItem {
  id: PostureId
  title: string
  subtitle: string
  src: string
  badge: string
  orientationTag: string
  credit?: string
  checkpoints: string[]
}

/** 技法图视角：第一人称低头看向指板，← 琴头 · 琴体 →（与 HandDiagrams 的方向约定一致）。 */
const FIRST_PERSON_VIEW = '第一人称低头视角 · ← 琴头 · 琴体 →'
const FIRST_PERSON_ORIENTATION_TAG = '← 琴头在左 · 琴体 →'
/** 和弦图视角：对面老师正面实拍，画面中琴头与琴枕在右侧（按原图方向展示，不可水平镜像）。 */
const OPPOSITE_VIEW_SUBTITLE = '对面老师正面实拍 · 琴体 ← · 琴头在右 →'
const CHORD_ORIENTATION_TAG = '琴体 ← · 琴头在右 →'
const CHORD_CREDIT = '真人实拍 · Wikimedia Commons (CC BY-SA 3.0 / PD)'

// oxlint-disable-next-line react/only-export-components -- 数据表与组件同文件（规格要求），侧栏面板需导入它
export const POSTURE_ASSETS: PostureItem[] = [
  {
    id: 'chord-em',
    title: 'Em 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-em.jpg',
    badge: 'Em 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '2 指按 5 弦 2 品、3 指并拢按 4 弦 2 品，两指紧挨立在 2 品',
      '1 指、4 指自然微屈离开指板，不碰响其他弦',
      '手腕略向前送，指尖立起，避免指腹压闷 3 弦空弦',
    ],
  },
  {
    id: 'chord-am',
    title: 'Am 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-am.jpg',
    badge: 'Am 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '1 指按 2 弦 1 品、2 指按 4 弦 2 品、3 指并拢按 3 弦 2 品',
      '2、3 指紧贴品格右端品丝，1 指立起不碰 1 弦空弦',
      '虎口留出空隙，拇指抵琴颈背后中线，不要贴死琴颈',
    ],
  },
  {
    id: 'chord-c',
    title: 'C 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-c.jpg',
    badge: 'C 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '1 指按 2 弦 1 品、2 指按 4 弦 2 品、3 指按 5 弦 3 品',
      '三指指弓立起，避开中间的 3 弦与 1 弦空弦',
      '指尖贴紧品格右端品丝按实，避免打品滋滋声',
    ],
  },
  {
    id: 'chord-g',
    title: 'G 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-g.jpg',
    badge: 'G 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '常用 1-2-3 指（1指5弦2品、2指6弦3品、3指1弦3品），或如图用 2-3-4 指（方便切 C）',
      '六根弦全发声，空弦不要被任何指腹压闷',
      '跨度大时拇指放松抵住琴颈背后，指尖立直向品丝借力',
    ],
  },
  {
    id: 'chord-d',
    title: 'D 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-d.jpg',
    badge: 'D 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '1 指按 3 弦 2 品、2 指按 1 弦 2 品、3 指按 2 弦 3 品',
      '经典三角指型，三根手指互不干扰、各自立直',
      '3 指按 2 弦 3 品时指尖立起，不要碰哑 1 弦',
    ],
  },
  {
    id: 'chord-dm',
    title: 'Dm 和弦 · 左手按弦',
    subtitle: OPPOSITE_VIEW_SUBTITLE,
    src: '/assets/postures/chord-dm.jpg',
    badge: 'Dm 和弦',
    orientationTag: CHORD_ORIENTATION_TAG,
    credit: CHORD_CREDIT,
    checkpoints: [
      '1 指按 1 弦 1 品、2 指按 3 弦 2 品、3 指按 2 弦 3 品',
      '三指集中在 1–3 品，1 指立起不要压到下面的 2 弦',
      '指尖贴品格右端按实，4 弦空弦保持透亮不闷',
    ],
  },
  {
    id: 'left-spider',
    title: '左手 1-2-3-4 立指按品',
    subtitle: FIRST_PERSON_VIEW,
    src: '/assets/postures/left-spider.jpg',
    badge: '左手立指',
    orientationTag: FIRST_PERSON_ORIENTATION_TAG,
    checkpoints: [
      '四指紧贴品格右端、靠琴体品丝内侧立指按品，一指一品',
      '拇指抵琴颈背后中线，掌心留空不贴死琴颈',
      '按 1→2→3→4 时前面已落的手指保留不抬，换弦逐指平移',
    ],
  },
  {
    id: 'right-pima',
    title: '右手 p-i-m-a 分解拨弦',
    subtitle: FIRST_PERSON_VIEW,
    src: '/assets/postures/right-pima.jpg',
    badge: '右手拨弦',
    orientationTag: FIRST_PERSON_ORIENTATION_TAG,
    checkpoints: [
      '手腕悬空微拱：p 管 6/5/4 弦，i/m/a 轻靠 3/2/1 弦上方待命',
      '手指往掌心方向勾弦，不要整只手往上拔',
      '小指放松不支面板；a 指拨 1 弦时多给一点力补音量',
    ],
  },
  {
    id: 'right-strum-pick',
    title: '右手持拨片扫弦',
    subtitle: FIRST_PERSON_VIEW,
    src: '/assets/postures/right-strum-pick.jpg',
    badge: '右手扫弦',
    orientationTag: FIRST_PERSON_ORIENTATION_TAG,
    checkpoints: [
      '拇指与弯曲食指侧面稳捏拨片，拨片只露出约半厘米',
      '手腕放松像钟摆一样下上扫，上扫只轻拂高音弦',
      '空扫拍手腕照常摆动但不碰弦，保持律动不断拍',
    ],
  },
]

const POSTURE_BY_ID = new Map<PostureId, PostureItem>(
  POSTURE_ASSETS.map((item) => [item.id, item]),
)

// oxlint-disable-next-line react/only-export-components -- 辅助函数与组件同文件（规格要求），侧栏面板需导入它
export function getPostureItem(id: string): PostureItem | undefined {
  return POSTURE_BY_ID.get(id as PostureId)
}

const CHORD_NAME_BY_LOWER: Record<string, string> = {
  em: 'Em',
  am: 'Am',
  c: 'C',
  g: 'G',
  d: 'D',
  dm: 'Dm',
}

function normalizeChordName(raw: string | null | undefined): string | null {
  if (!raw) return null
  return CHORD_NAME_BY_LOWER[raw.trim().toLowerCase()] ?? null
}

/** 和弦名 → 对应左手实拍图的 id（如 'Em' → 'chord-em'），非六个开放和弦返回 null。 */
// oxlint-disable-next-line react/only-export-components -- 辅助函数与组件同文件（规格要求），侧栏面板需导入它
export function chordPostureId(name: string | null | undefined): PostureId | null {
  const normalized = normalizeChordName(name)
  return normalized ? (`chord-${normalized.toLowerCase()}` as PostureId) : null
}

/**
 * 从课程 ID 的连字符分词中提取和弦名（如 s2-chord-em → Em、s2-switch-em-am → Em/Am）。
 * 分词精确匹配可避免 'chord' 里的字母 c 被误判为 C 和弦；s2-chord-gd 的 gd 展开为 G、D。
 */
function chordNamesFromLessonId(lessonId: string): string[] {
  const out: string[] = []
  for (const token of lessonId.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!token) continue
    if (token === 'gd') {
      out.push('G', 'D')
      continue
    }
    const name = CHORD_NAME_BY_LOWER[token]
    if (name) out.push(name)
  }
  return out
}

function collectItems(ids: readonly PostureId[]): PostureItem[] {
  const seen = new Set<string>()
  const out: PostureItem[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    const item = POSTURE_BY_ID.get(id)
    if (item) out.push(item)
  }
  return out
}

/**
 * 按课程选用要展示的实拍手型图。
 * 和弦来源（按顺序去重、只认 Em/Am/C/G/D/Dm）：chordNames 参数 → activeChordName →
 * lesson.chordNames / lesson.switchPair / lesson.progression / lesson.notes 的 chordName → 课程 ID 分词。
 * （Lesson 类型真实字段只有以上这些，没有单数 chordName 或复数 chords 字段。）
 */
// oxlint-disable-next-line react/only-export-components -- 辅助函数与组件同文件（规格要求），侧栏面板需导入它
export function selectPosturesForLesson(
  lesson: Lesson,
  activeChordName?: string | null,
  chordNames?: string[],
): PostureItem[] {
  if (
    lesson.id === 's0-right-hand' ||
    lesson.id === 's0-thumb-bass' ||
    lesson.id === 's0-ima-roll'
  )
    return collectItems(['right-pima'])
  if (lesson.id === 's0-open-check') return collectItems(['right-pima', 'left-spider'])
  if (lesson.id === 's3-etude-romance') return collectItems(['right-pima', 'left-spider'])
  if (lesson.travisStage) return collectItems(['chord-am', 'right-pima'])

  const orderedChords: string[] = []
  const seenChords = new Set<string>()
  const addChord = (raw: string | null | undefined) => {
    const name = normalizeChordName(raw)
    if (name && !seenChords.has(name)) {
      seenChords.add(name)
      orderedChords.push(name)
    }
  }
  chordNames?.forEach(addChord)
  addChord(activeChordName)
  lesson.chordNames?.forEach(addChord)
  lesson.switchPair?.forEach(addChord)
  lesson.progression?.forEach(addChord)
  lesson.notes?.forEach((note) => addChord(note.chordName))
  chordNamesFromLessonId(lesson.id).forEach(addChord)

  const isChordLesson =
    lesson.kind === 'chord_check' ||
    lesson.kind === 'chord_switch' ||
    lesson.kind === 'strum' ||
    lesson.kind === 'arpeggio'

  if (isChordLesson && orderedChords.length > 0) {
    const ids: PostureId[] = orderedChords.map(
      (name) => `chord-${name.toLowerCase()}` as PostureId,
    )
    if (lesson.kind === 'strum') ids.push('right-strum-pick')
    else if (lesson.kind === 'arpeggio' || lesson.kind === 'chord_check') ids.push('right-pima')
    return collectItems(ids)
  }

  if (lesson.kind === 'arpeggio' && orderedChords.length === 0) {
    return collectItems(['right-pima', 'left-spider'])
  }

  if (
    lesson.kind === 'single_note' ||
    lesson.scale ||
    lesson.id.startsWith('s1-') ||
    lesson.id === 's4-scale'
  ) {
    return collectItems(['left-spider', 'right-pima'])
  }

  if (orderedChords.length > 0) {
    return collectItems(orderedChords.map((name) => `chord-${name.toLowerCase()}` as PostureId))
  }
  return collectItems(['left-spider', 'right-pima'])
}

interface PostureReferenceCardProps {
  items: PostureItem[]
  /** 当前正在练的和弦对应的手型 id，跟随时默认显示它（用户手动点选标签后以用户为准）。 */
  activeId?: string | null
  heading?: string
}

export default function PostureReferenceCard({
  items,
  activeId = null,
  heading = '真人手型示范 · 点图放大看细节',
}: PostureReferenceCardProps) {
  const itemsKey = items.map((item) => item.id).join(',')
  const [manualId, setManualId] = useState<string | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(() => new Set<string>())

  // 切课（items 组合变化）时重置手动点选，跟随新的 activeId（渲染期调整状态，React 官方推荐写法）。
  const [prevItemsKey, setPrevItemsKey] = useState(itemsKey)
  if (itemsKey !== prevItemsKey) {
    setPrevItemsKey(itemsKey)
    setManualId(null)
  }

  useEffect(() => {
    if (!lightboxOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightboxOpen(false)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [lightboxOpen])

  if (items.length === 0) return null

  const activeItem = activeId ? items.find((item) => item.id === activeId) : undefined
  const selected =
    (manualId ? items.find((item) => item.id === manualId) : undefined) ?? activeItem ?? items[0]
  const imageFailed = failedIds.has(selected.id)

  const markFailed = (id: string) =>
    setFailedIds((prev) => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })

  const fallback = (
    <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--sunken)] px-4 text-center">
      <Camera className="size-6 text-[var(--faint)]" aria-hidden />
      <span className="text-xs font-medium text-[var(--muted)]">
        {selected.title}实拍图暂不可用，对照下方「手型要点」先练起来
      </span>
    </span>
  )

  return (
    <section
      aria-label={heading}
      className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/55 p-3"
    >
      <h3 className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)] sm:text-[13px]">
        <Camera className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
        {heading}
      </h3>

      {items.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="选择要看的手型示范">
          {items.map((item) => {
            const isDisplayed = item.id === selected.id
            const isActiveChord = activeId !== null && item.id === activeId
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isDisplayed}
                title={`查看${item.title}`}
                onClick={() => setManualId(item.id)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isDisplayed
                    ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.14)] font-bold text-[rgb(var(--acc))]'
                    : isActiveChord
                      ? 'border-[rgb(var(--acc)/0.6)] bg-[var(--panel)] text-[var(--text)] hover:bg-[var(--sunken)]'
                      : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]'
                }`}
              >
                {item.badge}
                {isActiveChord && (
                  <span className="rounded-full bg-emerald-500/15 px-1.5 py-px text-[10px] font-bold leading-tight text-emerald-600 dark:text-emerald-300">
                    当前
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}

      <figure className="mt-2.5">
        <div className="relative overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--sunken)]">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={`放大查看${selected.title}实拍图`}
            className="block aspect-[16/10] w-full cursor-zoom-in"
          >
            {imageFailed ? (
              fallback
            ) : (
              <img
                key={selected.id}
                src={selected.src}
                alt={`${selected.title}真人手型实拍示范`}
                loading="lazy"
                onError={() => markFailed(selected.id)}
                className="h-full w-full object-cover"
              />
            )}
          </button>

          <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
            {selected.orientationTag}
          </span>
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
            {selected.badge}
          </span>
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label={`放大查看${selected.title}高清大图`}
            title="放大看细节"
            className="absolute right-2 top-9 flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
          >
            <ZoomIn className="size-4" aria-hidden />
          </button>

          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3 pb-2 pt-8">
            <span className="block truncate text-sm font-bold text-white">{selected.title}</span>
            <span className="block truncate text-[11px] text-white/85">{selected.subtitle}</span>
          </span>
        </div>

        <figcaption className="mt-2">
          <p className="text-[11px] font-bold text-[rgb(var(--acc))]">手型要点</p>
          <ul className="mt-1 space-y-1">
            {selected.checkpoints.map((point) => (
              <li
                key={point}
                className="flex items-start gap-1.5 text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]"
              >
                <Check
                  className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-300"
                  aria-hidden
                />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </figcaption>
      </figure>

      {lightboxOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${selected.title}高清大图`}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          >
            <figure
              onClick={(event) => event.stopPropagation()}
              className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[var(--panel)] shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[var(--text)]">{selected.title}</p>
                  <p className="truncate text-xs text-[var(--muted)]">{selected.subtitle}</p>
                  <span className="mt-1.5 inline-block rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold text-white">
                    {selected.orientationTag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="关闭高清大图"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>

              {imageFailed ? (
                <div className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-1.5 bg-[var(--sunken)] px-4 text-center">
                  <Camera className="size-8 text-[var(--faint)]" aria-hidden />
                  <span className="text-sm text-[var(--muted)]">
                    实拍图暂不可用，对照下方「手型要点」先练起来
                  </span>
                </div>
              ) : (
                <img
                  src={selected.src}
                  alt={`${selected.title}真人手型实拍示范高清图`}
                  onError={() => markFailed(selected.id)}
                  className="max-h-[68vh] w-full bg-black object-contain"
                />
              )}

              <figcaption className="px-4 py-3">
                <p className="text-xs font-bold text-[rgb(var(--acc))]">手型要点</p>
                <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-3">
                  {selected.checkpoints.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sunken)]/60 px-2.5 py-1.5 text-xs leading-relaxed text-[var(--muted)]"
                    >
                      <Check
                        className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-300"
                        aria-hidden
                      />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
                {selected.credit && (
                  <p className="mt-2 text-right text-[10px] text-[var(--faint)]">{selected.credit}</p>
                )}
              </figcaption>
            </figure>
          </div>,
          document.body,
        )}
    </section>
  )
}
