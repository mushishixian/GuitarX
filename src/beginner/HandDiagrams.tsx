import { useId } from 'react'

/**
 * Live left & right hand indicators (Yousician / Rocksmith style) + teaching mini-diagrams.
 * No hand imagery: precise glowing contact dots on a compact fretboard,
 * a clear pluck / pick / strum badge over the soundhole, and a 4-finger
 * status strip under each diagram so the active fingers read at a glance
 * without ever covering the strings.
 *
 * Unified orientation across ALL diagrams:
 *   LEFT  = ← 琴头 (headstock / nut / low frets)
 *   RIGHT = 琴体 → (body / bridge / higher frets)
 */

export type RightHandMode = 'fingerstyle' | 'strum' | 'pick'

export interface LeftFingerContact {
  /** 1 = 食指, 2 = 中指, 3 = 无名指, 4 = 小指 */
  finger: number
  /** 0 = 6弦 E .. 5 = 1弦 e */
  stringIdx: number
  /** Fret number (1..15) */
  fret: number
  /** Highlight as the currently active / just-struck finger */
  active?: boolean
  /** Keep finger held down (保留指) */
  keep?: boolean
}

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

const LEFT_THUMB_COLOR = '#64748b'

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

/**
 * Side-view mini comparison: ← 琴头 on the left, 琴体 → on the right.
 * Displayed inside teaching panels (LessonGuidePanel / SpiderGuidePanel).
 */
export function FretPositionMini() {
  return (
    <div
      className="grid grid-cols-2 gap-2"
      aria-label="按品位置侧视对比：琴头在左、琴体在右，正确应贴品格右端紧贴靠琴体一侧品丝内侧，易错是偏左靠琴头手指塌平打品"
    >
      {/* Correct */}
      <div className="min-w-0 rounded-xl border border-emerald-500/35 bg-[var(--panel)]/80 p-2">
        <svg
          viewBox="0 0 160 74"
          className="h-auto w-full select-none"
          role="img"
          aria-label="按品位置正确示范：琴头在左、琴体在右，指尖垂直立起贴品格右端，紧贴靠琴体一侧品丝内侧按实，实音干净"
        >
          <text x={6} y={11} fontSize={9.5} fill="var(--faint)" fontWeight={700}>← 琴头</text>
          <text x={154} y={11} textAnchor="end" fontSize={9.5} fill="var(--faint)" fontWeight={700}>琴体 →</text>
          <rect x={8} y={46} width={144} height={13} rx={3} fill="var(--fret-wood)" stroke="var(--border)" />
          <rect x={32} y={46} width={86} height={13} fill="#10b981" opacity={0.18} />
          <rect x={28} y={38} width={4} height={21} fill="var(--fret-wire)" opacity={0.65} />
          <rect x={118} y={34} width={5} height={25} fill="var(--fret-wire)" stroke="var(--muted)" strokeWidth={0.8} />
          <line x1={8} y1={43} x2={152} y2={43} stroke="var(--string-metal)" strokeWidth={2.2} strokeLinecap="round" />
          <path
            d="M94 6 C94 6 111 6 111 16 L110 38 C109 43 96 43 95 38 Z"
            fill="#eccab3"
            stroke="#b58363"
            strokeWidth={1.3}
          />
          <path d="M97 22 Q102.5 25 108 22" fill="none" stroke="#c39274" strokeWidth={1.1} />
          <circle cx={102.5} cy={43} r={4.5} fill={LEFT_FINGER_COLORS[1]} stroke="#ffffff" strokeWidth={1.2} />
          <text x={120.5} y={70} textAnchor="middle" fontSize={9.5} fill="var(--muted)" fontWeight={600}>品丝</text>
        </svg>
        <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">
          <span className="font-bold text-emerald-600 dark:text-emerald-300">✓ 贴品格右端</span>
          <span className="ml-1 text-[var(--text)]">立起按实 · 实音干净</span>
        </p>
      </div>
      {/* Wrong */}
      <div className="min-w-0 rounded-xl border border-amber-500/40 bg-[var(--panel)]/80 p-2">
        <svg
          viewBox="0 0 160 74"
          className="h-auto w-full select-none"
          role="img"
          aria-label="按品位置错误示范：琴头在左、琴体在右，手指偏左靠琴头塌平，离靠琴体一侧品丝过远，琴弦在右侧品丝处打品或闷音"
        >
          <text x={6} y={11} fontSize={9.5} fill="var(--faint)" fontWeight={700}>← 琴头</text>
          <text x={154} y={11} textAnchor="end" fontSize={9.5} fill="var(--faint)" fontWeight={700}>琴体 →</text>
          <rect x={8} y={46} width={144} height={13} rx={3} fill="var(--fret-wood)" stroke="var(--border)" />
          <rect x={32} y={46} width={86} height={13} fill="#f59e0b" opacity={0.14} />
          <rect x={28} y={38} width={4} height={21} fill="var(--fret-wire)" opacity={0.65} />
          <rect x={118} y={34} width={5} height={25} fill="var(--fret-wire)" stroke="var(--muted)" strokeWidth={0.8} />
          <line x1={8} y1={43} x2={152} y2={43} stroke="var(--string-metal)" strokeWidth={2.2} strokeLinecap="round" />
          <g transform="rotate(38 48 43)">
            <path
              d="M40 6 C40 6 56 6 56 16 L55 39 C54 44 42 44 41 39 Z"
              fill="#eccab3"
              stroke="#b58363"
              strokeWidth={1.3}
            />
          </g>
          <ellipse cx={48} cy={43} rx={12} ry={3.8} fill="#eccab3" stroke="#b58363" strokeWidth={1.1} />
          <path d="M96 31 q4 4 0 8 M103 28 q6 6 0 13" fill="none" stroke="#f59e0b" strokeWidth={1.6} strokeLinecap="round" />
          <circle cx={48} cy={43} r={3.6} fill="#f59e0b" stroke="#ffffff" strokeWidth={1} />
          <circle cx={112} cy={43} r={3.2} fill="#f59e0b" stroke="#ffffff" strokeWidth={1} />
          <text x={120.5} y={70} textAnchor="middle" fontSize={9.5} fill="var(--muted)" fontWeight={600}>品丝</text>
        </svg>
        <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">
          <span className="font-bold text-amber-600 dark:text-amber-300">× 偏左靠琴头</span>
          <span className="ml-1 text-[var(--text)]">塌平易打品/闷音</span>
        </p>
      </div>
    </div>
  )
}

export interface LeftHandDiagramProps {
  activeFingers?: number[] | null
  activeLeftFingers?: number[] | null
  highlightFinger?: number | 'T' | null
  highlightLeftFinger?: number | 'T' | null
  keepFingers?: number[] | null
  keepLeftFingers?: number[] | null
  /** 0 = 6弦 E .. 5 = 1弦 e */
  targetStringIdx?: number | null
  /** 0 = 空弦, 1..15 = 品位 */
  targetFret?: number | null
  baseFret?: number | null
  pressedContacts?: LeftFingerContact[] | null
  actionKey?: string | number
  compact?: boolean
  collapsibleFretMini?: boolean
}

// Wide horizontal fretboard inside LeftHandDiagram (viewBox 560x138 + status strip below)
const LH_NUT_X = 68
const LH_BAY_W = 114
const LH_NECK_TOP = 20
const LH_STRING_TOP = 30
const LH_STRING_GAP = 15.6
const lhStringY = (stringIdx: number) => LH_STRING_TOP + (5 - stringIdx) * LH_STRING_GAP // 5=1弦 top .. 0=6弦 bottom
const lhBayPressX = (bayIndex: number) => LH_NUT_X + bayIndex * LH_BAY_W + LH_BAY_W * 0.78

const LEFT_FINGER_NAMES: Record<number, string> = {
  1: '食指',
  2: '中指',
  3: '无名指',
  4: '小指',
}

export function LeftHandDiagram({
  activeFingers,
  activeLeftFingers,
  highlightFinger,
  highlightLeftFinger,
  keepFingers,
  keepLeftFingers,
  targetStringIdx = null,
  targetFret = null,
  baseFret = null,
  pressedContacts = null,
  actionKey = 0,
  compact = false,
}: LeftHandDiagramProps) {
  const active = activeFingers ?? activeLeftFingers ?? null
  const activeSet = active && active.length > 0 ? new Set(active) : null
  const highlight = highlightFinger ?? highlightLeftFinger ?? null
  const keepList = keepFingers ?? keepLeftFingers ?? null
  const keepSet = keepList && keepList.length > 0 ? new Set(keepList) : null

  // Determine the 4-fret window's starting fret
  const effectiveBaseFret = (() => {
    if (baseFret !== null && baseFret >= 1) return baseFret
    const contactFrets = (pressedContacts ?? []).map((c) => c.fret).filter((f) => f >= 1)
    if (contactFrets.length > 0) {
      const minF = Math.min(...contactFrets)
      return minF <= 4 ? 1 : minF
    }
    if (targetFret !== null && targetFret >= 1) {
      if (typeof highlight === 'number' && highlight >= 1 && highlight <= 4) {
        return Math.max(1, targetFret - (highlight - 1))
      }
      return targetFret <= 4 ? 1 : targetFret
    }
    return 1
  })()

  // Collect all active & kept fret contact points on the neck
  const fingerContacts = new Map<
    number,
    { x: number; y: number; stringIdx: number; fret: number; active: boolean; keep: boolean }
  >()

  if (pressedContacts && pressedContacts.length > 0) {
    for (const c of pressedContacts) {
      if (c.finger < 1 || c.finger > 4 || c.fret < 1) continue
      const bay = clamp(c.fret - effectiveBaseFret, 0, 3)
      fingerContacts.set(c.finger, {
        x: lhBayPressX(bay),
        y: lhStringY(c.stringIdx),
        stringIdx: c.stringIdx,
        fret: c.fret,
        active: Boolean(c.active) || highlight === c.finger,
        keep: Boolean(c.keep) || Boolean(keepSet?.has(c.finger)),
      })
    }
  }

  if (keepSet) {
    const refStr = targetStringIdx ?? 0
    for (const kf of keepSet) {
      if (fingerContacts.has(kf)) continue
      const bay = clamp(kf - 1, 0, 3)
      fingerContacts.set(kf, {
        x: lhBayPressX(bay),
        y: lhStringY(refStr),
        stringIdx: refStr,
        fret: effectiveBaseFret + bay,
        active: highlight === kf,
        keep: true,
      })
    }
  }

  if (typeof highlight === 'number' && highlight >= 1 && highlight <= 4 && !fingerContacts.has(highlight)) {
    const sIdx = targetStringIdx ?? 0
    const fret = targetFret !== null && targetFret >= 1 ? targetFret : effectiveBaseFret + (highlight - 1)
    const bay = clamp(fret - effectiveBaseFret, 0, 3)
    fingerContacts.set(highlight, {
      x: lhBayPressX(bay),
      y: lhStringY(sIdx),
      stringIdx: sIdx,
      fret,
      active: true,
      keep: Boolean(keepSet?.has(highlight)),
    })
  }

  const isOpenString = targetFret === 0 && fingerContacts.size === 0

  const statusPill = (() => {
    if (isOpenString) return '左手松开 · 弹空弦'
    if (highlight === 'T') return '拇指按弦 · 其余手指离弦'
    if (pressedContacts && pressedContacts.length >= 2) {
      const fs = [...new Set(pressedContacts.map((c) => c.finger))].sort((a, b) => a - b)
      return `同时按实 ${fs.join('/')}指`
    }
    if (typeof highlight === 'number' && highlight >= 1 && highlight <= 4) {
      const c = fingerContacts.get(highlight)
      const keepTxt = keepSet && keepSet.size > 0 ? ` · 保留 ${[...keepSet].join('/')}指` : ''
      return c ? `${highlight}指按 ${6 - c.stringIdx}弦${c.fret}品${keepTxt}` : `${highlight}指按弦${keepTxt}`
    }
    return '待命 · 贴品格右端'
  })()

  const fingerState = (fId: number) => {
    const contact = fingerContacts.get(fId)
    if (contact?.active) return 'active' as const
    if (contact?.keep) return 'keep' as const
    if (activeSet?.has(fId) && !contact) return 'ready' as const
    return 'idle' as const
  }

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${
        compact ? 'px-2.5 py-1.5' : 'p-2.5'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-[var(--text)]`}>左手实时按弦</span>
          <span
            className={`rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 ${compact ? 'text-[11px]' : 'text-xs'} font-bold text-[rgb(var(--acc))]`}
          >
            {statusPill}
          </span>
        </div>
        <span className="text-[11px] font-semibold text-[var(--faint)]">← 琴头 · 琴体 →</span>
      </div>

      <svg
        viewBox="0 0 560 138"
        className={`mx-auto h-auto w-full select-none overflow-hidden rounded-lg ${compact ? 'max-h-[142px]' : 'max-h-[175px]'}`}
        role="img"
        aria-label={`左手实时按弦示意图：琴头在左、琴体在右，当前${statusPill}`}
      >
        {/* Top orientation & fret numbers */}
        <text x={8} y={13} fontSize={12.5} fontWeight={700} fill="var(--muted)">← 琴头</text>
        <text x={552} y={13} textAnchor="end" fontSize={12.5} fontWeight={700} fill="var(--muted)">琴体 →</text>
        {[0, 1, 2, 3].map((bay) => (
          <text
            key={bay}
            x={LH_NUT_X + (bay + 0.5) * LH_BAY_W}
            y={13}
            textAnchor="middle"
            fontSize={12.5}
            fontWeight={700}
            fill="var(--faint)"
          >
            {effectiveBaseFret + bay}品
          </text>
        ))}

        {/* Compact Guitar Fretboard Neck (1弦 top -> 6弦 bottom) */}
        <rect
          x={LH_NUT_X}
          y={LH_NECK_TOP}
          width={LH_BAY_W * 4 + 18}
          height={98}
          rx={6}
          fill="var(--fret-wood)"
          stroke="var(--border2)"
          strokeWidth={1.2}
        />

        {/* Position inlay markers */}
        {[0, 1, 2, 3].map((bay) => {
          const fretNo = effectiveBaseFret + bay
          if (![3, 5, 7, 9, 12].includes(fretNo)) return null
          const ix = LH_NUT_X + (bay + 0.5) * LH_BAY_W
          return fretNo === 12 ? (
            <g key={`inlay-${bay}`} opacity={0.35}>
              <circle cx={ix} cy={LH_NECK_TOP + 28} r={3.2} fill="var(--gauge-tick)" />
              <circle cx={ix} cy={LH_NECK_TOP + 70} r={3.2} fill="var(--gauge-tick)" />
            </g>
          ) : (
            <circle key={`inlay-${bay}`} cx={ix} cy={LH_NECK_TOP + 49} r={3.5} fill="var(--gauge-tick)" opacity={0.35} />
          )
        })}

        {/* Nut on left + 4 fret wires */}
        <line
          x1={LH_NUT_X}
          y1={LH_NECK_TOP - 2}
          x2={LH_NUT_X}
          y2={LH_NECK_TOP + 100}
          stroke={effectiveBaseFret === 1 ? 'var(--nut-fill)' : 'var(--fret-wire)'}
          strokeWidth={effectiveBaseFret === 1 ? 5.5 : 2}
          strokeLinecap="round"
        />
        {[1, 2, 3, 4].map((i) => (
          <line
            key={`fw-${i}`}
            x1={LH_NUT_X + i * LH_BAY_W}
            y1={LH_NECK_TOP + 1}
            x2={LH_NUT_X + i * LH_BAY_W}
            y2={LH_NECK_TOP + 97}
            stroke="var(--fret-wire)"
            strokeWidth={1.8}
          />
        ))}

        {/* 6 Horizontal Strings (top = 1弦 e thinnest .. bottom = 6弦 E thickest) */}
        {[5, 4, 3, 2, 1, 0].map((sIdx) => {
          const y = lhStringY(sIdx)
          const displayRow = 5 - sIdx
          const isTargetStr = targetStringIdx === sIdx
          const activeColor =
            typeof highlight === 'number' && LEFT_FINGER_COLORS[highlight]
              ? LEFT_FINGER_COLORS[highlight]
              : 'var(--acc-hex)'
          return (
            <g key={`lh-s-${sIdx}`}>
              <text
                x={28}
                y={y + 4}
                textAnchor="middle"
                fontSize={12}
                fontWeight={isTargetStr ? 800 : 600}
                fill={isTargetStr ? activeColor : 'var(--faint)'}
              >
                {displayRow + 1}弦
              </text>
              <g
                key={isTargetStr ? `lvib-${sIdx}-${actionKey}` : `lidle-${sIdx}`}
                className={isTargetStr ? 'gx-string-vibrate' : undefined}
              >
                <line
                  x1={50}
                  y1={y}
                  x2={548}
                  y2={y}
                  stroke={isTargetStr ? activeColor : 'var(--string-metal)'}
                  strokeWidth={isTargetStr ? Math.max(2.1, 1.0 + displayRow * 0.28) : 0.95 + displayRow * 0.26}
                  opacity={isTargetStr ? 1 : 0.75}
                />
              </g>
            </g>
          )
        })}

        {/* Open-string indicator left of nut */}
        {isOpenString && targetStringIdx !== null && (
          <g key={`lopen-${targetStringIdx}-${actionKey}`}>
            <circle
              cx={50}
              cy={lhStringY(targetStringIdx)}
              r={8}
              fill="none"
              stroke="var(--acc-hex)"
              strokeWidth={2}
              className="gx-contact-ripple"
            />
            <circle
              cx={50}
              cy={lhStringY(targetStringIdx)}
              r={5.5}
              fill="var(--acc-hex)"
              stroke="#ffffff"
              strokeWidth={1.3}
            />
          </g>
        )}

        {/* Precise glowing contact dots: 贴品格右端（靠品丝内侧），no hand covers the strings */}
        {[...fingerContacts.entries()].map(([fId, c]) => {
          const isAct = c.active
          const isKp = c.keep && !isAct
          const color = isKp ? '#f59e0b' : LEFT_FINGER_COLORS[fId]
          const r = isAct ? 8.0 : 7.4
          return (
            <g key={`lh-dot-${fId}-${actionKey}`}>
              <circle cx={c.x} cy={c.y} r={r + 4} fill={color} opacity={0.24} />
              {isAct && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={r + 2}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.2}
                  className="gx-contact-ripple"
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={r}
                fill={color}
                stroke="#ffffff"
                strokeWidth={1.8}
                className={isAct ? 'gx-finger-tap' : undefined}
              />
              <text
                x={c.x}
                y={c.y + 3.7}
                textAnchor="middle"
                fontSize={10.5}
                fontWeight={800}
                fill="#ffffff"
                pointerEvents="none"
              >
                {fId}
              </text>
              {isKp && (
                <g>
                  <circle cx={c.x - r - 8.5} cy={c.y} r={6} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.1} />
                  <text
                    x={c.x - r - 8.5}
                    y={c.y + 2.8}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight={800}
                    fill="#ffffff"
                    pointerEvents="none"
                  >
                    留
                  </text>
                </g>
              )}
            </g>
          )
        })}

        {/* Thumb highlight badge just left of the nut (when highlight === 'T') */}
        {highlight === 'T' && (
          <g>
            <circle cx={LH_NUT_X - 12} cy={LH_NECK_TOP + 6} r={7.5} fill={LEFT_THUMB_COLOR} stroke="#ffffff" strokeWidth={1.4} />
            <text x={LH_NUT_X - 12} y={LH_NECK_TOP + 9.5} textAnchor="middle" fontSize={8.5} fontWeight={800} fill="#ffffff">
              T
            </text>
          </g>
        )}

        {/* Bottom hint */}
        <text x={8} y={132} fontSize={11.5} fill="var(--faint)">
          {isOpenString ? '左手松开 · 弹空弦（琴枕左侧空弦圈）' : '指尖贴品格右端 · 紧贴靠琴体一侧品丝按实'}
        </text>
        <text x={552} y={132} textAnchor="end" fontSize={11.5} fontWeight={600} fill="var(--muted)">
          {effectiveBaseFret}–{effectiveBaseFret + 3}品窗口
        </text>
      </svg>

      {/* Left-hand 4-finger real-time status strip (no hand image, never covers frets) */}
      <div className={`${compact ? 'mt-1' : 'mt-1.5'} grid grid-cols-4 gap-1.5`} aria-label="左手四指实时状态">
        {([1, 2, 3, 4] as const).map((fId) => {
          const state = fingerState(fId)
          const contact = fingerContacts.get(fId)
          const color = LEFT_FINGER_COLORS[fId]
          const label =
            state === 'active'
              ? contact
                ? `按 ${6 - contact.stringIdx}弦${contact.fret}品`
                : '按实'
              : state === 'keep'
                ? '保留'
                : state === 'ready'
                  ? '待命'
                  : '离弦'
          return (
            <div
              key={`lh-pill-${fId}`}
              className="flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors"
              style={{
                borderColor: state === 'active' ? color : state === 'keep' ? '#f59e0b' : 'var(--border)',
                backgroundColor:
                  state === 'active'
                    ? color
                    : state === 'keep'
                      ? 'rgba(245, 158, 11, 0.16)'
                      : state === 'ready'
                        ? 'var(--panel)'
                        : 'transparent',
                boxShadow: state === 'active' ? `0 0 0 2px ${color}55, 0 2px 10px ${color}44` : undefined,
                opacity: state === 'idle' ? 0.55 : 1,
              }}
            >
              <span
                className={`flex ${compact ? 'h-5 w-5' : 'h-6 w-6'} shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white`}
                style={{ backgroundColor: state === 'active' || state === 'keep' ? (state === 'keep' ? '#f59e0b' : color) : color, opacity: state === 'idle' ? 0.45 : 1 }}
              >
                {fId}
              </span>
              <span className="min-w-0 leading-tight">
                <span
                  className="block truncate text-xs font-bold"
                  style={{ color: state === 'active' ? '#ffffff' : 'var(--text)' }}
                >
                  {LEFT_FINGER_NAMES[fId]}
                </span>
                <span
                  className={`block truncate text-[11px] font-semibold ${state === 'keep' ? 'text-amber-600 dark:text-amber-300' : ''}`}
                  style={{ color: state === 'active' ? 'rgba(255,255,255,0.92)' : state === 'keep' ? undefined : 'var(--faint)' }}
                >
                  {label}
                </span>
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export interface RightHandDiagramProps {
  mode?: RightHandMode
  activeFingers?: string[] | null
  activeRightFingers?: string[] | null
  highlightFinger?: string | null
  highlightRightFinger?: string | null
  /** 0 = 6弦 E (bottom) .. 5 = 1弦 e (top) */
  targetStringIdx?: number | null
  strokeDir?: 'down' | 'up' | null
  actionKey?: string | number
  compact?: boolean
}

const RH_STRING_TOP = 30
const RH_STRING_GAP = 15.6
const rhStringY = (stringIdx: number) => RH_STRING_TOP + (5 - stringIdx) * RH_STRING_GAP // 5=1弦 top .. 0=6弦 bottom

const RH_STRING_ROWS = [
  { stringIdx: 5, label: '1e', width: 1.1 },
  { stringIdx: 4, label: '2B', width: 1.4 },
  { stringIdx: 3, label: '3G', width: 1.75 },
  { stringIdx: 2, label: '4D', width: 2.1 },
  { stringIdx: 1, label: '5A', width: 2.4 },
  { stringIdx: 0, label: '6E', width: 2.8 },
] as const

const RIGHT_FINGER_META: { id: 'p' | 'i' | 'm' | 'a'; name: string; scope: string }[] = [
  { id: 'p', name: '拇指', scope: '6/5/4弦' },
  { id: 'i', name: '食指', scope: '3弦' },
  { id: 'm', name: '中指', scope: '2弦' },
  { id: 'a', name: '无名指', scope: '1弦' },
]

export function RightHandDiagram({
  mode = 'fingerstyle',
  activeFingers,
  activeRightFingers,
  highlightFinger,
  highlightRightFinger,
  targetStringIdx = null,
  strokeDir = null,
  actionKey = 0,
  compact = false,
}: RightHandDiagramProps) {
  const uid = useId().replace(/:/g, '')
  const active = activeFingers ?? activeRightFingers ?? null
  const activeSet = active && active.length > 0 ? new Set(active) : null
  const highlight = highlightFinger ?? highlightRightFinger ?? null

  const activeStrSet = new Set<number>()
  if (mode === 'strum') {
    if (strokeDir === 'up') {
      activeStrSet.add(3)
      activeStrSet.add(4)
      activeStrSet.add(5)
    } else {
      for (let s = 0; s < 6; s++) activeStrSet.add(s)
    }
  } else if (targetStringIdx !== null && targetStringIdx >= 0 && targetStringIdx <= 5) {
    activeStrSet.add(targetStringIdx)
  } else if (highlight === 'p') {
    activeStrSet.add(0)
    activeStrSet.add(1)
    activeStrSet.add(2)
  } else if (highlight === 'i') {
    activeStrSet.add(3)
  } else if (highlight === 'm') {
    activeStrSet.add(4)
  } else if (highlight === 'a') {
    activeStrSet.add(5)
  }

  const activeColor =
    mode === 'strum'
      ? 'var(--acc-hex)'
      : highlight && RIGHT_FINGER_COLORS[highlight]
        ? RIGHT_FINGER_COLORS[highlight]
        : 'var(--acc-hex)'

  const pickStr = targetStringIdx !== null ? targetStringIdx : 0
  const pickDir = strokeDir ?? (highlight === 'm' ? 'up' : 'down')

  // Pluck badge anchor: directly above the soundhole centre on the target string.
  const pluckBadgeX = 270
  const pluckBadgeY =
    targetStringIdx !== null
      ? rhStringY(targetStringIdx)
      : highlight === 'p'
        ? rhStringY(0)
        : highlight === 'i'
          ? rhStringY(3)
          : highlight === 'm'
            ? rhStringY(4)
            : highlight === 'a'
              ? rhStringY(5)
              : rhStringY(0)

  // New orientation (1e top -> 6E bottom): 下拨 6->1 travels bottom->top on
  // page (-Y, gx-pluck-up); 勾弦/上拨 1->6 travels top->bottom (+Y, gx-pluck-down).
  const strokeAnimClass =
    mode === 'strum'
      ? strokeDir === 'up'
        ? 'gx-strum-up'
        : 'gx-strum-down'
      : mode === 'pick'
        ? pickDir === 'up'
          ? 'gx-pluck-down'
          : 'gx-pluck-up'
        : highlight === 'p'
          ? 'gx-pluck-up'
          : highlight === 'i' || highlight === 'm' || highlight === 'a'
            ? 'gx-pluck-down'
            : undefined

  const statusPill = (() => {
    if (mode === 'strum') return strokeDir === 'up' ? '↑ 上扫高音弦' : '↓ 下扫全弦'
    if (mode === 'pick') {
      const sLabel = targetStringIdx !== null ? `${6 - targetStringIdx}弦` : '单弦'
      return `${pickDir === 'up' ? '↑上拨' : '↓下拨'} / ${highlight === 'm' ? 'm指' : 'i指'} ${sLabel}`
    }
    if (highlight && RIGHT_FINGER_COLORS[highlight]) {
      const sLabel = targetStringIdx !== null ? `拨 ${6 - targetStringIdx}弦` : '拨弦'
      return `${highlight}指 ${sLabel}`
    }
    return 'p管6/5/4 · i/m/a管3/2/1'
  })()

  const isFingerActive = (id: string) => {
    if (mode === 'strum') return false
    if (mode === 'pick') return highlight === id || (id === 'i' && highlight === null)
    if (highlight) return highlight === id
    return activeSet?.has(id) ?? false
  }

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${
        compact ? 'px-2.5 py-1.5' : 'p-2.5'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className={`${compact ? 'text-xs' : 'text-sm'} font-bold text-[var(--text)]`}>右手实时拨弦</span>
          <span
            className={`rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 ${compact ? 'text-[11px]' : 'text-xs'} font-bold text-[rgb(var(--acc))]`}
          >
            {statusPill}
          </span>
        </div>
        <span className="text-[11px] font-semibold text-[var(--faint)]">← 琴头 · 琴桥 →</span>
      </div>

      <svg
        viewBox="0 0 560 138"
        className={`mx-auto h-auto w-full select-none overflow-hidden rounded-lg ${compact ? 'max-h-[142px]' : 'max-h-[175px]'}`}
        role="img"
        aria-label={`右手实时拨弦示意图：琴头在左、琴桥在右，上方1弦最细、下方6弦最粗（与指板和六线谱同向），当前${statusPill}`}
      >
        <defs>
          <radialGradient id={`rh-hole-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#09090b" stopOpacity="0.52" />
            <stop offset="82%" stopColor="#18181b" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#18181b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Guitar body + acoustic soundhole rosette */}
        <rect x={14} y={20} width={532} height={98} rx={12} fill="var(--fret-wood)" opacity={0.48} stroke="var(--border)" />
        <circle cx={270} cy={69} r={43} fill={`url(#rh-hole-${uid})`} />
        <circle cx={270} cy={69} r={41} fill="none" stroke="var(--border2)" strokeWidth={1.6} opacity={0.55} />
        <circle cx={270} cy={69} r={36} fill="none" stroke="var(--border)" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.45} />

        {/* Orientation strip */}
        <text x={14} y={13} fontSize={12.5} fontWeight={700} fill="var(--muted)">← 琴头</text>
        <text x={546} y={13} textAnchor="end" fontSize={12.5} fontWeight={700} fill="var(--muted)">琴桥 →</text>

        {/* 6 Horizontal Vibrating Strings (top = 1e thinnest .. bottom = 6E thickest) */}
        {RH_STRING_ROWS.map((row) => {
          const y = rhStringY(row.stringIdx)
          const isStrActive = activeStrSet.has(row.stringIdx)
          return (
            <g key={`rh-s-${row.stringIdx}`}>
              <g
                key={isStrActive ? `rvib-${row.stringIdx}-${actionKey}` : `ridle-${row.stringIdx}`}
                className={isStrActive ? 'gx-string-vibrate' : undefined}
              >
                <line
                  x1={26}
                  y1={y}
                  x2={502}
                  y2={y}
                  stroke={isStrActive ? activeColor : 'var(--string-metal)'}
                  strokeWidth={isStrActive ? row.width + 1.1 : row.width}
                  strokeLinecap="round"
                  opacity={isStrActive ? 1 : 0.72}
                />
              </g>
              <text
                x={512}
                y={y + 4.5}
                fontSize={12.5}
                fontWeight={isStrActive ? 800 : 600}
                fill={isStrActive ? activeColor : 'var(--faint)'}
              >
                {row.label}
              </text>
            </g>
          )
        })}

        {/* Strum sweep directional arc */}
        {mode === 'strum' && (
          <g
            key={`strum-arc-${strokeDir ?? 'down'}-${actionKey}`}
            className={strokeDir === 'up' ? 'gx-strum-up' : 'gx-strum-down'}
          >
            {strokeDir === 'up' ? (
              <>
                <path
                  d="M268 27 C250 38 250 52 268 64"
                  fill="none"
                  stroke="var(--acc-hex)"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
                <polygon points="268,67 260,55 276,55" fill="var(--acc-hex)" />
              </>
            ) : (
              <>
                <path
                  d="M268 108 C250 84 250 54 268 30"
                  fill="none"
                  stroke="var(--acc-hex)"
                  strokeWidth={4.5}
                  strokeLinecap="round"
                />
                <polygon points="268,26 260,38 276,38" fill="var(--acc-hex)" />
              </>
            )}
          </g>
        )}

        {/* Pluck / pick badge above the soundhole on the target string (no hand covers the strings) */}
        {mode !== 'strum' && (
          <g
            key={`pluck-${mode}-${highlight ?? ''}-${pickStr}-${actionKey}`}
            className={strokeAnimClass}
          >
            <circle
              cx={pluckBadgeX}
              cy={pluckBadgeY}
              r={13}
              fill="none"
              stroke={activeColor}
              strokeWidth={2.2}
              className="gx-contact-ripple"
            />
            {mode === 'pick' ? (
              <g>
                <path
                  d={`M${pluckBadgeX - 12} ${pluckBadgeY - 14} C${pluckBadgeX - 3} ${pluckBadgeY - 15} ${pluckBadgeX + 9} ${pluckBadgeY - 15} ${pluckBadgeX + 12} ${pluckBadgeY - 6} L${pluckBadgeX} ${pluckBadgeY + 11} L${pluckBadgeX - 12} ${pluckBadgeY - 6} Z`}
                  fill="#d97706"
                  stroke="#fef3c7"
                  strokeWidth={1.4}
                />
                <text x={pluckBadgeX} y={pluckBadgeY - 2} textAnchor="middle" fontSize={12} fontWeight={900} fill="#ffffff">
                  {pickDir === 'up' ? '↑' : '↓'}
                </text>
              </g>
            ) : highlight && RIGHT_FINGER_COLORS[highlight] ? (
              <g>
                <circle
                  cx={pluckBadgeX}
                  cy={pluckBadgeY}
                  r={11.5}
                  fill={RIGHT_FINGER_COLORS[highlight]}
                  stroke="#ffffff"
                  strokeWidth={1.8}
                />
                <text
                  x={pluckBadgeX}
                  y={pluckBadgeY + 4}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={800}
                  fill="#ffffff"
                >
                  {highlight}
                </text>
                <rect x={pluckBadgeX + 15} y={pluckBadgeY - 9} width={34} height={18} rx={9} fill="var(--panel)" stroke={RIGHT_FINGER_COLORS[highlight]} strokeWidth={1.2} />
                <text
                  x={pluckBadgeX + 32}
                  y={pluckBadgeY + 3.8}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={800}
                  fill={RIGHT_FINGER_COLORS[highlight]}
                  pointerEvents="none"
                >
                  {highlight === 'p' ? '下拨' : '勾弦'}
                </text>
              </g>
            ) : null}
          </g>
        )}

        {/* Bottom legend inside SVG */}
        <text x={14} y={132} fontSize={11.5} fill="var(--faint)">
          {mode === 'strum'
            ? strokeDir === 'up'
              ? '上扫：从 1 弦回扫高音 3–1 弦'
              : '下扫：从 6 弦扫向 1 弦（全 6 弦）'
            : mode === 'pick'
              ? pickDir === 'up'
                ? '上拨：拨片由下往上挑弦'
                : '下拨：拨片由上往下拨弦'
              : '与指板同向（上1弦最细 · 下6弦最粗）'}
        </text>
        <text x={546} y={132} textAnchor="end" fontSize={11.5} fontWeight={600} fill="var(--muted)">
          p 6/5/4 · i 3 · m 2 · a 1
        </text>
      </svg>

      {/* Right-hand real-time status strip */}
      {mode === 'fingerstyle' ? (
        <div className={`${compact ? 'mt-1' : 'mt-1.5'} grid grid-cols-4 gap-1.5`} aria-label="右手四指实时状态">
          {RIGHT_FINGER_META.map((meta) => {
            const isAct = isFingerActive(meta.id)
            const color = RIGHT_FINGER_COLORS[meta.id]
            return (
              <div
                key={`rh-pill-${meta.id}`}
                className="flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors"
                style={{
                  borderColor: isAct ? color : 'var(--border)',
                  backgroundColor: isAct ? color : 'transparent',
                  boxShadow: isAct ? `0 0 0 2px ${color}55, 0 2px 10px ${color}44` : undefined,
                  opacity: isAct ? 1 : 0.55,
                }}
              >
                <span
                  className={`flex ${compact ? 'h-5 w-5' : 'h-6 w-6'} shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white`}
                  style={{ backgroundColor: isAct ? 'rgba(255,255,255,0.28)' : color, opacity: isAct ? 1 : 0.45 }}
                >
                  {meta.id}
                </span>
                <span className="min-w-0 leading-tight">
                  <span
                    className="block truncate text-xs font-bold"
                    style={{ color: isAct ? '#ffffff' : 'var(--text)' }}
                  >
                    {meta.name}
                  </span>
                  <span
                    className="block truncate text-[11px] font-semibold"
                    style={{ color: isAct ? 'rgba(255,255,255,0.92)' : 'var(--faint)' }}
                  >
                    {isAct ? (targetStringIdx !== null ? `${6 - targetStringIdx}弦发力` : '发力') : meta.scope}
                  </span>
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <div className={`${compact ? 'mt-1' : 'mt-1.5'} flex flex-wrap items-center gap-1.5`} aria-label="右手拨弦动作状态">
          <span
            className="rounded-full px-3 py-1 text-xs font-extrabold text-white"
            style={{ backgroundColor: 'var(--acc-hex)' }}
          >
            {mode === 'strum'
              ? strokeDir === 'up'
                ? '↑ 上扫高音弦（3–1）'
                : '↓ 下扫全弦（6–1）'
              : pickDir === 'up'
                ? '↑ 上拨'
                : '↓ 下拨'}
          </span>
          <span className="text-xs font-semibold text-[var(--muted)]">
            {mode === 'strum'
              ? strokeDir === 'up'
                ? '从 1 弦回扫高音 3–1 弦'
                : '从 6 弦扫向 1 弦，六弦齐响'
              : `${highlight === 'm' ? 'm 指持拨片' : 'i 指持拨片'} · ${targetStringIdx !== null ? `目标 ${6 - targetStringIdx}弦` : '单弦'}`}
          </span>
        </div>
      )}
    </div>
  )
}

export function TabDirectionMini() {
  const rows = [
    { label: 'e', stringNo: 1, y: 20, width: 1.2 },
    { label: 'B', stringNo: 2, y: 36, width: 1.6 },
    { label: 'G', stringNo: 3, y: 52, width: 2 },
    { label: 'D', stringNo: 4, y: 68, width: 2.4 },
    { label: 'A', stringNo: 5, y: 84, width: 2.8 },
    { label: 'E', stringNo: 6, y: 100, width: 3.2 },
  ] as const

  return (
    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--panel)]/75 px-3 py-2">
      <svg
        viewBox="0 0 288 136"
        className="h-auto w-full select-none"
        role="img"
        aria-label="六线谱方向小图：从左向右读（时间顺序），最上面是最细的1弦e，最下面是最粗的6弦E，0表示空弦，品格数越大越靠琴体右方"
      >
        <path d="M40 9 H116" fill="none" stroke="var(--muted)" strokeWidth={1.8} strokeLinecap="round" />
        <polygon points="112,4 124,9 112,14" fill="var(--muted)" />
        <text x={130} y={13} fontSize={10} fontWeight={600} fill="var(--muted)">从左向右读（时间顺序）</text>
        {rows.map((row) => (
          <g key={row.stringNo}>
            <line x1={38} y1={row.y} x2={208} y2={row.y} stroke="var(--string-metal)" strokeWidth={row.width} strokeLinecap="round" opacity={0.85} />
            <text x={30} y={row.y + 4} textAnchor="end" fontSize={12} fontWeight={700} fill="var(--text)">{row.label}</text>
            <text
              x={216}
              y={row.y + 4}
              fontSize={9}
              fontWeight={row.stringNo === 1 || row.stringNo === 6 ? 700 : 500}
              fill={row.stringNo === 1 || row.stringNo === 6 ? 'var(--text)' : 'var(--faint)'}
            >
              {row.stringNo === 1 ? '1弦 e 最细' : row.stringNo === 6 ? '6弦 E 最粗' : `${row.stringNo}弦`}
            </text>
          </g>
        ))}
        <line x1={38} y1={16} x2={38} y2={104} stroke="var(--border2)" strokeWidth={1.2} />
        <line x1={208} y1={16} x2={208} y2={104} stroke="var(--border2)" strokeWidth={1.2} />
        <text x={68} y={24} textAnchor="middle" fontSize={13} fontWeight={800} fill="var(--text)">0</text>
        <text x={112} y={40} textAnchor="middle" fontSize={13} fontWeight={800} fill="var(--text)">2</text>
        <text x={144} y={120} textAnchor="middle" fontSize={9.5} fill="var(--muted)">0 = 空弦 · 2 = 第2品 · 数字越大越靠琴体右方</text>
      </svg>
      <p className="mt-1 text-xs leading-snug text-[var(--muted)]">
        <span className="font-bold text-[var(--text)]">注意：</span>六线谱与主指板/和弦图一样，最上面是最细的 1弦 e，最下面是最粗的 6弦 E。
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
  targetStringIdx?: number | null
  targetFret?: number | null
  baseFret?: number | null
  pressedContacts?: LeftFingerContact[] | null
  strokeDir?: 'down' | 'up' | null
  actionKey?: string | number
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
  targetStringIdx = null,
  targetFret = null,
  baseFret = null,
  pressedContacts = null,
  strokeDir = null,
  actionKey = 0,
  compact = false,
}: HandGuideStripProps) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <LeftHandDiagram
        activeFingers={activeLeftFingers ?? undefined}
        highlightFinger={highlightLeftFinger ?? null}
        keepFingers={keepFingers ?? keepLeftFingers ?? null}
        targetStringIdx={targetStringIdx}
        targetFret={targetFret}
        baseFret={baseFret}
        pressedContacts={pressedContacts}
        actionKey={actionKey}
        compact={compact}
      />
      <RightHandDiagram
        mode={mode}
        activeFingers={activeRightFingers ?? undefined}
        highlightFinger={highlightRightFinger ?? null}
        targetStringIdx={targetStringIdx}
        strokeDir={strokeDir}
        actionKey={actionKey}
        compact={compact}
      />
    </div>
  )
}
