import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'

/**
 * Left/right hand teaching diagrams (pure SVG, theme-token driven).
 * Left hand: back-of-hand / fretboard-side view, thumb (T) on the LEFT
 * supporting the neck back, then 1 index -> 2 middle -> 3 ring -> 4 pinky.
 * Right hand: top-down playing view, thumb (p) on the LEFT over the low
 * strings, then i -> m -> a -> relaxed pinky; 6th (thickest) string on TOP.
 * Finger colours match ChordDiagram.tsx exactly.
 */

export type RightHandMode = 'fingerstyle' | 'strum' | 'pick'

const LEFT_FINGER_COLORS: Record<number, string> = {
  1: '#0284c7', // sky 食指
  2: '#7c3aed', // violet 中指
  3: '#ea580c', // orange 无名指
  4: '#e11d48', // rose 小指
}

const RIGHT_FINGER_COLORS: Record<string, string> = {
  p: '#f59e0b', // amber 拇指 -> 6/5/4弦
  i: '#0284c7', // sky 食指 -> 3弦
  m: '#7c3aed', // violet 中指 -> 2弦
  a: '#10b981', // emerald 无名指 -> 1弦
}

const LEFT_THUMB_COLOR = '#64748b' // slate 拇指托背
const SKIN_FILL = 'var(--panel)'
const SKIN_STROKE = 'var(--border2)'

function FingertipBadge({
  cx,
  cy,
  label,
  color,
  highlighted,
  dashed = false,
  keep = false,
}: {
  cx: number
  cy: number
  label: string
  color: string
  highlighted?: boolean
  dashed?: boolean
  keep?: boolean
}) {
  return (
    <g>
      {highlighted && (
        <>
          <circle cx={cx} cy={cy} r={17} fill="none" stroke={color} strokeWidth={2.5} className="gx-pulse-ring" />
          <circle cx={cx} cy={cy} r={14} fill={color} opacity={0.22} />
        </>
      )}
      {keep && !highlighted && (
        <>
          <circle cx={cx} cy={cy} r={14.5} fill="none" stroke="#f59e0b" strokeWidth={2.2} />
          <circle cx={cx + 11} cy={cy - 11} r={6.5} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.2} />
          <text x={cx + 11} y={cy - 8} textAnchor="middle" fontSize={8.5} fontWeight={800} fill="#ffffff">
            留
          </text>
        </>
      )}
      <circle
        cx={cx}
        cy={cy}
        r={11}
        fill={dashed ? 'none' : color}
        stroke={dashed ? 'var(--faint)' : '#ffffff'}
        strokeWidth={dashed ? 1.6 : 1.6}
        strokeDasharray={dashed ? '3 3' : undefined}
      />
      {!dashed && (
        <path
          d={`M ${cx - 5} ${cy - 6} Q ${cx} ${cy - 10} ${cx + 5} ${cy - 6}`}
          fill="none"
          stroke="#ffffff"
          strokeWidth={1.4}
          strokeLinecap="round"
          opacity={0.65}
        />
      )}
      <text
        x={cx}
        y={cy + 4}
        textAnchor="middle"
        fontSize={label.length > 1 ? 10 : 12}
        fontWeight={800}
        fill={dashed ? 'var(--faint)' : '#ffffff'}
      >
        {label}
      </text>
    </g>
  )
}

/** Side-view mini comparison: correct (tight to the fret wire) vs buzzing. */
function FretPositionMini() {
  return (
    <div className="mt-2 grid grid-cols-2 gap-1.5" aria-label="按品位置侧视对比：正确应紧贴品丝靠琴体一侧，易错是偏左太扁平">
      {/* Correct */}
      <div className="min-w-0 rounded-lg border border-emerald-500/35 bg-[var(--panel)]/65 px-1.5 py-1.5">
        <svg viewBox="0 0 160 72" className="h-auto w-full select-none" role="img" aria-label="按品位置正确示范：指尖垂直立起，紧贴品丝靠琴体一侧按实，实音干净">
          <rect x={8} y={44} width={144} height={13} rx={3} fill="var(--fret-wood)" stroke="var(--border)" />
          <rect x={84} y={32} width={5} height={25} fill="var(--fret-wire)" stroke="var(--muted)" strokeWidth={0.8} />
          <rect x={28} y={36} width={4} height={21} fill="var(--fret-wire)" opacity={0.5} />
          <line x1={8} y1={41} x2={152} y2={41} stroke="var(--string-metal)" strokeWidth={2.2} strokeLinecap="round" />
          <rect x={98} y={5} width={18} height={37} rx={9} fill={SKIN_FILL} stroke={SKIN_STROKE} strokeWidth={1.4} />
          <path d="M100 22 Q107 25 114 22" fill="none" stroke="var(--border)" strokeWidth={1.2} />
          <circle cx={107} cy={41} r={4.5} fill={LEFT_FINGER_COLORS[1]} stroke="#ffffff" strokeWidth={1.1} />
          <text x={150} y={24} textAnchor="end" fontSize={9} fill="var(--faint)" fontWeight={600}>琴体→</text>
          <text x={86.5} y={68} textAnchor="middle" fontSize={9} fill="var(--muted)">品丝</text>
        </svg>
        <p className="mt-1 text-[11px] leading-tight text-[var(--muted)]">
          <span className="font-bold text-emerald-600 dark:text-emerald-300">✓ 贴品丝右侧</span>
          <span className="ml-1 text-[var(--text)]">实音干净</span>
        </p>
      </div>
      {/* Buzzing / wrong */}
      <div className="min-w-0 rounded-lg border border-amber-500/40 bg-[var(--panel)]/65 px-1.5 py-1.5">
        <svg viewBox="0 0 160 72" className="h-auto w-full select-none" role="img" aria-label="按品位置错误示范：手指偏左太扁平，离品丝过远，容易滋滋声打品或闷音">
          <rect x={8} y={44} width={144} height={13} rx={3} fill="var(--fret-wood)" stroke="var(--border)" />
          <rect x={84} y={32} width={5} height={25} fill="var(--fret-wire)" stroke="var(--muted)" strokeWidth={0.8} />
          <rect x={28} y={36} width={4} height={21} fill="var(--fret-wire)" opacity={0.5} />
          <line x1={8} y1={41} x2={152} y2={41} stroke="var(--string-metal)" strokeWidth={2.2} strokeLinecap="round" />
          <g transform="rotate(36 66 42)">
            <rect x={57} y={4} width={18} height={39} rx={9} fill={SKIN_FILL} stroke={SKIN_STROKE} strokeWidth={1.4} />
            <path d="M59 22 Q66 25 73 22" fill="none" stroke="var(--border)" strokeWidth={1.2} />
          </g>
          <ellipse cx={62} cy={42} rx={13} ry={4} fill={SKIN_FILL} stroke={SKIN_STROKE} strokeWidth={1.2} />
          <path d="M38 30 q4 4 0 8 M43 27 q6 6 0 13" fill="none" stroke="#f59e0b" strokeWidth={1.5} strokeLinecap="round" />
          <circle cx={62} cy={42} r={3.6} fill="#f59e0b" stroke="#ffffff" strokeWidth={1} />
          <text x={150} y={24} textAnchor="end" fontSize={9} fill="var(--faint)" fontWeight={600}>琴体→</text>
          <text x={86.5} y={68} textAnchor="middle" fontSize={9} fill="var(--muted)">品丝</text>
        </svg>
        <p className="mt-1 text-[11px] leading-tight text-[var(--muted)]">
          <span className="font-bold text-amber-600 dark:text-amber-300">× 偏左太扁</span>
          <span className="ml-1 text-[var(--text)]">打品/闷音</span>
        </p>
      </div>
    </div>
  )
}

export interface LeftHandDiagramProps {
  /** 本课涉及的左手指（1-4）；不传/空数组 = 全部正常亮度。0/'T' 不用于此数组。 */
  activeFingers?: number[] | null
  /** 别名（与 HandGuideStrip 的命名一致）。 */
  activeLeftFingers?: number[] | null
  /** 当前音对应的左手指（1-4；0 或 'T' 表示拇指托背）。 */
  highlightFinger?: number | 'T' | null
  highlightLeftFinger?: number | 'T' | null
  /** 保留指（1-4）：已按住不抬的手指，琥珀圈「留」高亮。 */
  keepFingers?: number[] | null
  keepLeftFingers?: number[] | null
  compact?: boolean
  /** 默认折叠按品位置侧视对比小图，让左右手示意同屏显示不需下拉。 */
  collapsibleFretMini?: boolean
}

const LEFT_FINGERS = [
  { id: 1, cx: 132, x: 118, w: 28, top: 34, h: 100, joints: [64, 92], name: '食指' },
  { id: 2, cx: 171, x: 157, w: 28, top: 20, h: 114, joints: [52, 84], name: '中指' },
  { id: 3, cx: 210, x: 196, w: 28, top: 30, h: 104, joints: [60, 88], name: '无名指' },
  { id: 4, cx: 248, x: 236, w: 24, top: 48, h: 86, joints: [74, 94], name: '小指' },
] as const

export function LeftHandDiagram({
  activeFingers,
  activeLeftFingers,
  highlightFinger,
  highlightLeftFinger,
  keepFingers,
  keepLeftFingers,
  compact = false,
  collapsibleFretMini = false,
}: LeftHandDiagramProps) {
  const [showFretMini, setShowFretMini] = useState(!collapsibleFretMini)
  const active = activeFingers ?? activeLeftFingers ?? null
  const activeSet = active && active.length > 0 ? new Set(active) : null
  const highlight = highlightFinger ?? highlightLeftFinger ?? null
  const thumbHighlighted = highlight === 'T' || highlight === 0
  const keepList = keepFingers ?? keepLeftFingers ?? null
  const keepSet = keepList && keepList.length > 0 ? new Set(keepList) : null

  return (
    <div className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${compact ? 'p-2' : 'p-3'}`}>
      <div className="mb-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h3 className="text-xs font-bold text-[var(--text)]">
          左手按弦 <span className="font-medium text-[var(--muted)]">1-2-3-4 + 拇指</span>
        </h3>
        <span className="text-[11px] text-[var(--faint)]">掌心朝自己</span>
      </div>

      <svg
        viewBox="0 0 340 202"
        className={`mx-auto h-auto w-full select-none ${compact ? 'max-w-[252px]' : 'max-w-[330px]'}`}
        role="img"
        aria-label="左手按弦示意图：从左到右依次是拇指T在琴颈背面托撑、食指1、中指2、无名指3、小指4，四指指尖立起按弦"
      >
        {/* Neck / fretboard band behind the hand */}
        <rect x={16} y={118} width={308} height={36} rx={9} fill="var(--fret-wood)" opacity={0.95} stroke="var(--border)" />
        {[82, 138, 194, 250, 306].map((x) => (
          <line key={x} x1={x} y1={120} x2={x} y2={152} stroke="var(--fret-wire)" strokeWidth={1.8} />
        ))}
        {[124, 129, 134, 139, 144, 148].map((y, i) => (
          <line key={y} x1={20} y1={y} x2={320} y2={y} stroke="var(--string-metal)" strokeWidth={0.75 + i * 0.12} opacity={0.5} />
        ))}
        <text x={320} y={111} textAnchor="end" fontSize={9.5} fontWeight={600} fill="var(--faint)">琴颈 · 品丝</text>

        {/* Thumb (T) — leftmost, angled, pad against the neck back */}
        <g opacity={thumbHighlighted ? 1 : 0.92}>
          <g transform="rotate(-28 84 148)">
            <rect x={68} y={98} width={30} height={58} rx={15} fill={SKIN_FILL} stroke={thumbHighlighted ? LEFT_THUMB_COLOR : SKIN_STROKE} strokeWidth={thumbHighlighted ? 2.4 : 1.5} />
            <path d="M72 128 Q83 132 94 128" fill="none" stroke="var(--border)" strokeWidth={1.2} />
          </g>
        </g>

        {/* Four fretting fingers (capsules) behind the palm */}
        {LEFT_FINGERS.map((f) => {
          const color = LEFT_FINGER_COLORS[f.id]
          const isKeep = keepSet !== null && keepSet.has(f.id)
          const dimmed = !isKeep && activeSet !== null && !activeSet.has(f.id)
          const isHighlight = highlight === f.id
          return (
            <g key={f.id} opacity={dimmed ? 0.42 : 1} style={{ transition: 'opacity 0.2s ease' }}>
              <rect
                x={f.x}
                y={f.top}
                width={f.w}
                height={f.h}
                rx={f.w / 2}
                fill={SKIN_FILL}
                stroke={isHighlight ? color : isKeep ? '#f59e0b' : SKIN_STROKE}
                strokeWidth={isHighlight ? 2.4 : isKeep ? 2 : 1.5}
              />
            </g>
          )
        })}

        {/* Tapered palm + wrist */}
        <path
          d="M114 114 C114 102 262 102 262 118 L258 158 C256 174 242 182 224 182 L148 182 C126 182 110 170 108 152 Z"
          fill={SKIN_FILL}
          stroke={SKIN_STROKE}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <rect x={128} y={168} width={118} height={11} rx={5.5} style={{ fill: 'rgb(var(--acc) / 0.16)' }} stroke="var(--border)" />

        {/* Finger joint creases */}
        {LEFT_FINGERS.map((f) => (
          <g key={`joint-${f.id}`}>
            {f.joints.map((y) => (
              <path key={y} d={`M ${f.x + 4} ${y} Q ${f.cx} ${y + 3.5} ${f.x + f.w - 4} ${y}`} fill="none" stroke="var(--border)" strokeWidth={1.2} opacity={0.85} />
            ))}
          </g>
        ))}

        {/* Fingertip badges + names */}
        <g opacity={thumbHighlighted ? 1 : 0.92}>
          <FingertipBadge cx={62} cy={110} label="T" color={LEFT_THUMB_COLOR} highlighted={thumbHighlighted} />
          <text x={62} y={195} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="var(--muted)">拇指·托背</text>
        </g>
        {LEFT_FINGERS.map((f) => {
          const color = LEFT_FINGER_COLORS[f.id]
          const isKeep = keepSet !== null && keepSet.has(f.id)
          const dimmed = !isKeep && activeSet !== null && !activeSet.has(f.id)
          return (
            <g key={`badge-${f.id}`} opacity={dimmed ? 0.45 : 1} style={{ transition: 'opacity 0.2s ease' }}>
              <FingertipBadge cx={f.cx} cy={f.top + 11} label={String(f.id)} color={color} highlighted={highlight === f.id} keep={isKeep} />
              <text x={f.cx} y={195} textAnchor="middle" fontSize={10.5} fontWeight={700} fill={dimmed ? 'var(--faint)' : 'var(--text)'}>{f.name}</text>
            </g>
          )
        })}
      </svg>

      {keepSet !== null && (
        <p className="mt-1 text-center text-[10px] leading-tight text-[var(--muted)]">
          <span className="font-semibold text-[var(--text)]">跳动圈 = 当前落指</span>
          <span className="mx-1 text-[var(--faint)]">·</span>
          <span className="font-semibold text-amber-600 dark:text-amber-300">琥珀圈「留」= 保留指按住不抬</span>
        </p>
      )}

      {collapsibleFretMini ? (
        <div className="mt-1.5">
          <button
            type="button"
            onClick={() => setShowFretMini((v) => !v)}
            aria-expanded={showFretMini}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--panel)]/65 px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
          >
            <span>按品位置正误对比（贴品丝右侧 ✓ vs 偏左打品 ×）</span>
            {showFretMini ? <ChevronUp className="size-3.5 shrink-0" aria-hidden /> : <ChevronDown className="size-3.5 shrink-0" aria-hidden />}
          </button>
          {showFretMini && <FretPositionMini />}
        </div>
      ) : (
        <FretPositionMini />
      )}
    </div>
  )
}

export interface RightHandDiagramProps {
  mode?: RightHandMode
  activeFingers?: string[] | null
  activeRightFingers?: string[] | null
  highlightFinger?: string | null
  highlightRightFinger?: string | null
  compact?: boolean
}

const RIGHT_FINGERS = [
  { id: 'i', cx: 132, x: 119, w: 26, top: 48, h: 78, name: '食指', target: '3弦' },
  { id: 'm', cx: 176, x: 163, w: 26, top: 40, h: 86, name: '中指', target: '2弦' },
  { id: 'a', cx: 220, x: 207, w: 26, top: 48, h: 78, name: '无名指', target: '1弦' },
] as const

const STRING_ROWS = [
  { stringNo: 6, label: '6弦 E', y: 146, width: 3.1 },
  { stringNo: 5, label: '5弦 A', y: 158, width: 2.7 },
  { stringNo: 4, label: '4弦 D', y: 170, width: 2.3 },
  { stringNo: 3, label: '3弦 G', y: 182, width: 1.9 },
  { stringNo: 2, label: '2弦 B', y: 194, width: 1.5 },
  { stringNo: 1, label: '1弦 e', y: 206, width: 1.2 },
] as const

function targetStringsFor(finger: string): number[] {
  if (finger === 'p') return [6, 5, 4]
  if (finger === 'i') return [3]
  if (finger === 'm') return [2]
  if (finger === 'a') return [1]
  return []
}

export function RightHandDiagram({
  mode = 'fingerstyle',
  activeFingers,
  activeRightFingers,
  highlightFinger,
  highlightRightFinger,
  compact = false,
}: RightHandDiagramProps) {
  const active = activeFingers ?? activeRightFingers ?? null
  const activeSet = active && active.length > 0 ? new Set(active) : null
  const highlight = highlightFinger ?? highlightRightFinger ?? null

  const isDimmed = (id: string) => {
    if (activeSet === null) return false
    if (mode === 'pick' && id === 'p') return false // thumb grips the pick with i
    return !activeSet.has(id)
  }
  const highlightedStrings = highlight ? new Set(targetStringsFor(highlight)) : new Set<number>()
  const arcOpacity = mode === 'fingerstyle' ? 0.85 : mode === 'pick' ? 0.2 : 0.16

  return (
    <div className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${compact ? 'p-2' : 'p-3'}`}>
      <div className="mb-0.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h3 className="text-xs font-bold text-[var(--text)]">
          右手拨弦 <span className="font-medium text-[var(--muted)]">p-i-m-a</span>
        </h3>
        <span className="text-[11px] text-[var(--faint)]">俯视（上方=6弦最粗）</span>
      </div>

      <svg
        viewBox="0 0 340 218"
        className={`mx-auto h-auto w-full select-none ${compact ? 'max-w-[252px]' : 'max-w-[330px]'}`}
        role="img"
        aria-label="右手拨弦示意图：俯视实弹视角，上方是6弦最粗，拇指p管低音弦，食指i管3弦，中指m管2弦，无名指a管1弦，小指放松不支面板"
      >
        {/* Forearm cuff */}
        <rect x={128} y={6} width={96} height={18} rx={9} style={{ fill: 'rgb(var(--acc) / 0.14)' }} stroke="var(--border)" />

        {/* Thumb (p) — leftmost, angled down toward the low strings */}
        <g opacity={isDimmed('p') ? 0.42 : 1} style={{ transition: 'opacity 0.2s ease' }}>
          <g transform="rotate(28 96 66)">
            <rect x={81} y={54} width={30} height={64} rx={15} fill={SKIN_FILL} stroke={highlight === 'p' ? RIGHT_FINGER_COLORS.p : SKIN_STROKE} strokeWidth={highlight === 'p' ? 2.4 : 1.5} />
            <path d="M85 90 Q96 93 107 90" fill="none" stroke="var(--border)" strokeWidth={1.2} />
          </g>
        </g>

        {/* i / m / a fingers pointing down */}
        {RIGHT_FINGERS.map((f) => {
          const color = RIGHT_FINGER_COLORS[f.id]
          const isHighlight = highlight === f.id
          return (
            <g key={f.id} opacity={isDimmed(f.id) ? 0.42 : 1} style={{ transition: 'opacity 0.2s ease' }}>
              <rect x={f.x} y={f.top} width={f.w} height={f.h} rx={f.w / 2} fill={SKIN_FILL} stroke={isHighlight ? color : SKIN_STROKE} strokeWidth={isHighlight ? 2.4 : 1.5} />
            </g>
          )
        })}

        {/* Pinky — relaxed, soft dashed outline */}
        <g opacity={0.75}>
          <rect x={246} y={60} width={22} height={60} rx={11} fill={SKIN_FILL} stroke="var(--faint)" strokeWidth={1.4} strokeDasharray="4 3" />
        </g>

        {/* Tapered back of hand */}
        <path
          d="M112 22 C112 14 240 14 240 24 L258 64 C258 80 242 86 226 86 L124 86 C106 86 98 78 100 62 Z"
          fill={SKIN_FILL}
          stroke={SKIN_STROKE}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />

        {/* Visible joint creases below the palm edge */}
        {RIGHT_FINGERS.map((f) => (
          <path key={`rjoint-${f.id}`} d={`M ${f.x + 4} 102 Q ${f.cx} 105 ${f.x + f.w - 4} 102`} fill="none" stroke="var(--border)" strokeWidth={1.2} opacity={0.85} />
        ))}

        {/* Fingertip badges */}
        <g opacity={isDimmed('p') ? 0.45 : 1} style={{ transition: 'opacity 0.2s ease' }}>
          <FingertipBadge cx={72} cy={108} label="p" color={RIGHT_FINGER_COLORS.p} highlighted={highlight === 'p'} />
        </g>
        {RIGHT_FINGERS.map((f) => (
          <g key={`rbadge-${f.id}`} opacity={isDimmed(f.id) ? 0.45 : 1} style={{ transition: 'opacity 0.2s ease' }}>
            <FingertipBadge cx={f.cx} cy={118} label={f.id} color={RIGHT_FINGER_COLORS[f.id]} highlighted={highlight === f.id} />
          </g>
        ))}
        <g opacity={0.8}>
          <FingertipBadge cx={257} cy={114} label="…" color="var(--faint)" dashed />
        </g>

        {/* Six horizontal strings: top = 6th (thickest), bottom = 1st (thinnest) */}
        {STRING_ROWS.map((row) => {
          const isTarget = highlightedStrings.has(row.stringNo)
          const strokeColor = isTarget && highlight ? (RIGHT_FINGER_COLORS[highlight] ?? 'var(--string-metal)') : 'var(--string-metal)'
          return (
            <g key={row.stringNo}>
              <line x1={44} y1={row.y} x2={276} y2={row.y} stroke={strokeColor} strokeWidth={isTarget ? row.width + 0.8 : row.width} strokeLinecap="round" opacity={isTarget ? 1 : 0.8} />
              <text x={284} y={row.y + 4} fontSize={10.5} fontWeight={isTarget ? 800 : 600} fill={isTarget && highlight ? (RIGHT_FINGER_COLORS[highlight] ?? 'var(--muted)') : 'var(--muted)'}>{row.label}</text>
            </g>
          )
        })}

        {/* Fingerstyle guide arcs: fingertip -> its string(s) */}
        {mode === 'fingerstyle' && (
          <g fill="none" strokeLinecap="round" opacity={arcOpacity}>
            <path d="M72 120 C75 144 96 158 124 158" stroke={RIGHT_FINGER_COLORS.p} strokeWidth={2} strokeDasharray="4 3" />
            <path d="M132 130 C134 152 142 168 148 178" stroke={RIGHT_FINGER_COLORS.i} strokeWidth={2} strokeDasharray="4 3" />
            <path d="M176 130 C180 158 190 178 196 190" stroke={RIGHT_FINGER_COLORS.m} strokeWidth={2} strokeDasharray="4 3" />
            <path d="M220 130 C224 162 230 186 234 202" stroke={RIGHT_FINGER_COLORS.a} strokeWidth={2} strokeDasharray="4 3" />
            <polygon points="116,153 130,156 121,166" fill={RIGHT_FINGER_COLORS.p} stroke="none" />
            <polygon points="141,173 154,176 144,186" fill={RIGHT_FINGER_COLORS.i} stroke="none" />
            <polygon points="189,185 202,188 192,198" fill={RIGHT_FINGER_COLORS.m} stroke="none" />
            <polygon points="227,197 241,199 233,210" fill={RIGHT_FINGER_COLORS.a} stroke="none" />
          </g>
        )}
        {mode === 'pick' && (
          <g fill="none" strokeLinecap="round" opacity={arcOpacity}>
            <path d="M132 130 C134 152 142 168 148 178" stroke={RIGHT_FINGER_COLORS.i} strokeWidth={2} strokeDasharray="4 3" />
            <path d="M176 130 C180 158 190 178 196 190" stroke={RIGHT_FINGER_COLORS.m} strokeWidth={2} strokeDasharray="4 3" />
          </g>
        )}

        {/* Strum sweep arrows */}
        {mode === 'strum' && (
          <g fill="none" strokeLinecap="round">
            <path d="M52 150 C114 146 194 176 248 205" stroke="var(--acc-hex)" strokeWidth={4.2} opacity={0.95} />
            <polygon points="232,192 256,205 233,213" fill="var(--acc-hex)" stroke="none" />
            <path d="M250 196 C182 170 104 160 60 162" stroke="var(--acc-hex)" strokeWidth={2.8} opacity={0.55} />
            <polygon points="76,154 52,162 76,170" fill="var(--acc-hex)" stroke="none" opacity={0.55} />
          </g>
        )}

        {/* Pick / alternating-finger overlay */}
        {mode === 'pick' && (
          <g>
            <polygon points="88,120 112,120 100,141" fill={RIGHT_FINGER_COLORS.p} fillOpacity={0.92} stroke="#ffffff" strokeWidth={1.2} />
            <line x1={144} y1={138} x2={164} y2={138} stroke="#0284c7" strokeWidth={2.4} strokeLinecap="round" />
            <polygon points="136,138 146,133 146,143" fill="#0284c7" />
            <polygon points="172,138 162,133 162,143" fill="#7c3aed" />
          </g>
        )}
      </svg>

      {/* Mode banner */}
      {mode === 'strum' && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-[rgb(var(--acc))] px-2 py-1 font-bold text-white">↓ 下扫（重拍全弦）</span>
          <span className="rounded-md border border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] px-2 py-1 font-semibold text-[rgb(var(--acc))]">↑ 上扫（轻扫 3–1 高音弦）</span>
          <span className="text-[var(--muted)]">手腕放松，像甩水一样画弧</span>
        </div>
      )}
      {mode === 'pick' && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md border border-[var(--border)] bg-[var(--panel)]/70 px-2 py-1 font-semibold text-[var(--text)]">
            <span className="font-bold text-sky-600 dark:text-sky-300">i</span>–<span className="font-bold text-violet-600 dark:text-violet-300">m</span> 指弹交替
          </span>
          <span className="rounded-md border border-[var(--border)] bg-[var(--panel)]/70 px-2 py-1 font-semibold text-[var(--text)]">↓↑ 拨片交替（拇指+食指握拨片）</span>
        </div>
      )}

      {/* Finger legend chips */}
      <div className={`mt-1.5 flex flex-wrap gap-1 ${compact ? 'text-[10px]' : 'text-xs'}`}>
        {(
          compact
            ? ([
                ['p', '6/5/4弦'],
                ['i', '3弦'],
                ['m', '2弦'],
                ['a', '1弦'],
              ] as const)
            : ([
                ['p', '拇指 · 6/5/4弦低音'],
                ['i', '食指 · 3弦'],
                ['m', '中指 · 2弦'],
                ['a', '无名指 · 1弦'],
              ] as const)
        ).map(([id, label]) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel)]/70 px-1.5 py-0.5 font-medium text-[var(--muted)]">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: RIGHT_FINGER_COLORS[id] }} aria-hidden />
            <span className="font-bold text-[var(--text)]">{id}</span> {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border2)] bg-[var(--panel)]/50 px-1.5 py-0.5 font-medium text-[var(--muted)]">
          小指放松
        </span>
      </div>
    </div>
  )
}

export function TabDirectionMini() {
  const rows = [
    { label: 'e', stringNo: 1, y: 18, width: 1.2 },
    { label: 'B', stringNo: 2, y: 34, width: 1.6 },
    { label: 'G', stringNo: 3, y: 50, width: 2 },
    { label: 'D', stringNo: 4, y: 66, width: 2.4 },
    { label: 'A', stringNo: 5, y: 82, width: 2.8 },
    { label: 'E', stringNo: 6, y: 98, width: 3.2 },
  ] as const

  return (
    <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--panel)]/60 px-2.5 py-2">
      <svg viewBox="0 0 260 122" className="h-auto w-full select-none" role="img" aria-label="六线谱方向小图：最上面是最细的1弦e，最下面是最粗的6弦E，数字0表示空弦，2表示第2品，从左向右读">
        <path d="M56 8 H148" fill="none" stroke="var(--muted)" strokeWidth={1.8} strokeLinecap="round" />
        <polygon points="144,3 156,8 144,13" fill="var(--muted)" />
        <text x={162} y={12} fontSize={10} fontWeight={600} fill="var(--muted)">从左向右读</text>
        {rows.map((row) => (
          <g key={row.stringNo}>
            <line x1={44} y1={row.y} x2={216} y2={row.y} stroke="var(--string-metal)" strokeWidth={row.width} strokeLinecap="round" opacity={0.85} />
            <text x={36} y={row.y + 4} textAnchor="end" fontSize={12} fontWeight={700} fill="var(--text)">{row.label}</text>
            <text x={224} y={row.y + 4} fontSize={9} fill="var(--faint)">{row.stringNo}弦</text>
          </g>
        ))}
        <line x1={44} y1={14} x2={44} y2={102} stroke="var(--border2)" strokeWidth={1.2} />
        <line x1={216} y1={14} x2={216} y2={102} stroke="var(--border2)" strokeWidth={1.2} />
        <text x={74} y={22} textAnchor="middle" fontSize={13} fontWeight={800} fill="var(--text)">0</text>
        <text x={118} y={38} textAnchor="middle" fontSize={13} fontWeight={800} fill="var(--text)">2</text>
        <text x={130} y={118} textAnchor="middle" fontSize={10} fill="var(--muted)">0 = 空弦 · 2 = 第2品</text>
      </svg>
      <p className="mt-1 text-xs leading-snug text-[var(--muted)]">
        <span className="font-bold text-[var(--text)]">注意：</span>六线谱方向与低头看琴相反，最上面是最细的 1弦
      </p>
    </div>
  )
}

export interface HandGuideStripProps {
  mode?: RightHandMode
  activeLeftFingers?: number[] | null
  activeRightFingers?: string[] | null
  highlightLeftFinger?: number | 'T' | null
  highlightRightFinger?: string | null
  keepFingers?: number[] | null
  keepLeftFingers?: number[] | null
  compact?: boolean
  collapsibleFretMini?: boolean
}

export function HandGuideStrip({
  mode = 'fingerstyle',
  activeLeftFingers,
  activeRightFingers,
  highlightLeftFinger,
  highlightRightFinger,
  keepFingers,
  keepLeftFingers,
  compact = false,
  collapsibleFretMini = false,
}: HandGuideStripProps) {
  return (
    <div className={compact ? 'grid min-w-0 gap-2' : 'grid min-w-0 gap-3 md:grid-cols-2'}>
      <LeftHandDiagram activeFingers={activeLeftFingers ?? undefined} highlightFinger={highlightLeftFinger ?? null} keepFingers={keepFingers ?? keepLeftFingers ?? null} compact={compact} collapsibleFretMini={collapsibleFretMini} />
      <RightHandDiagram mode={mode} activeFingers={activeRightFingers ?? undefined} highlightFinger={highlightRightFinger ?? null} compact={compact} />
    </div>
  )
}
