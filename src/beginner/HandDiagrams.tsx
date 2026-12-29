import { useId } from 'react'

/**
 * Studio-illustrated animated left & right hand visualizers + teaching mini-diagrams.
 * Uses transparent, anatomically accurate human hand illustrations
 * (`/assets/hands/left-hand.png` & `/assets/hands/right-hand.png`) overlaid on
 * crisp live SVG fretboards & vibrating guitar strings.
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

// Horizontal fretboard inside LeftHandDiagram (viewBox 380x188)
const LH_NUT_X = 56
const LH_BAY_W = 72
const LH_NECK_TOP = 20
const LH_STRING_TOP = 28
const LH_STRING_GAP = 10
const lhStringY = (stringIdx: number) => LH_STRING_TOP + (5 - stringIdx) * LH_STRING_GAP // 5=1弦 top .. 0=6弦 bottom
const lhBayPressX = (bayIndex: number) => LH_NUT_X + bayIndex * LH_BAY_W + LH_BAY_W * 0.76

// Real transparent PNG `/assets/hands/left-hand.png` (520x722) rendered at 192x267
// Exact fingertip normalized coordinates measured directly from the cutout grid:
const LH_IMG_W = 192
const LH_IMG_H = Math.round(LH_IMG_W * (722 / 520)) // 267
const LH_BASE_X = 78
const LH_BASE_Y = 76
const LH_PIVOT_X = LH_BASE_X + LH_IMG_W * 0.55
const LH_PIVOT_Y = LH_BASE_Y + LH_IMG_H * 0.58

const LH_TIPS: Record<number | 'T', { lx: number; ly: number; label: string }> = {
  T: { lx: LH_IMG_W * 0.095, ly: LH_IMG_H * 0.365, label: 'T' },
  1: { lx: LH_IMG_W * 0.375, ly: LH_IMG_H * 0.09, label: '1' },
  2: { lx: LH_IMG_W * 0.60, ly: LH_IMG_H * 0.065, label: '2' },
  3: { lx: LH_IMG_W * 0.76, ly: LH_IMG_H * 0.155, label: '3' },
  4: { lx: LH_IMG_W * 0.92, ly: LH_IMG_H * 0.275, label: '4' },
}

function rotateAround(x: number, y: number, cx: number, cy: number, deg: number): { x: number; y: number } {
  if (deg === 0) return { x, y }
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = x - cx
  const dy = y - cy
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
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
  const uid = useId().replace(/:/g, '')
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

  // Smoothly tilt & position the REAL human left hand so the active fingertip lands
  // pixel-exact on the target string & fret (including pinky on 1弦4品!)
  let handTx = 0
  let handTy = isOpenString ? 18 : 8
  let handRot = 0
  let primaryFinger: number | null = null

  if (typeof highlight === 'number' && fingerContacts.has(highlight)) {
    primaryFinger = highlight
  } else if (fingerContacts.size > 0) {
    const activeOnes = [...fingerContacts.entries()].filter(([, c]) => c.active)
    if (activeOnes.length === 1) {
      primaryFinger = activeOnes[0][0]
    }
  }

  if (primaryFinger !== null) {
    handRot = primaryFinger === 1 ? 5 : primaryFinger === 2 ? 0 : primaryFinger === 3 ? -11 : -22
    const c = fingerContacts.get(primaryFinger)!
    const tip = LH_TIPS[primaryFinger]
    const rt = rotateAround(LH_BASE_X + tip.lx, LH_BASE_Y + tip.ly, LH_PIVOT_X, LH_PIVOT_Y, handRot)
    handTx = clamp(c.x - rt.x, -72, 98)
    handTy = clamp(c.y - rt.y, -112, 16)
  } else if (fingerContacts.size > 0) {
    // Auto-tilt hand along the natural chord diagonal (e.g. C slopes down-right, Em slopes up-right)
    const entries = [...fingerContacts.entries()].sort((a, b) => a[0] - b[0])
    if (entries.length >= 2) {
      const [fA, cA] = entries[0]
      const [fB, cB] = entries[entries.length - 1]
      const tipA = LH_TIPS[fA]
      const tipB = LH_TIPS[fB]
      const targetAngle = (Math.atan2(cB.y - cA.y, Math.max(12, cB.x - cA.x)) * 180) / Math.PI
      const handAngle = (Math.atan2(tipB.ly - tipA.ly, Math.max(12, tipB.lx - tipA.lx)) * 180) / Math.PI
      handRot = clamp(Math.round((targetAngle - handAngle) * 0.55), -16, 12)
    }
    let sumTx = 0
    let sumTy = 0
    for (const [fId, c] of entries) {
      const tip = LH_TIPS[fId]
      const rt = rotateAround(LH_BASE_X + tip.lx, LH_BASE_Y + tip.ly, LH_PIVOT_X, LH_PIVOT_Y, handRot)
      sumTx += c.x - rt.x
      sumTy += c.y - rt.y
    }
    handTx = clamp(sumTx / entries.length, -72, 92)
    handTy = clamp(sumTy / entries.length, -108, 16)
  }

  // Compute exact world positions of every real fingertip after rotation + translation
  const tipWorldPos = (fId: number | 'T') => {
    const tip = LH_TIPS[fId]
    const rt = rotateAround(LH_BASE_X + tip.lx, LH_BASE_Y + tip.ly, LH_PIVOT_X, LH_PIVOT_Y, handRot)
    return { x: rt.x + handTx, y: rt.y + handTy }
  }
  const hasFocus = fingerContacts.size > 0 || typeof highlight === 'number'

  const statusPill = (() => {
    if (isOpenString) return '左手松开 · 弹空弦'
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

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${
        compact ? 'px-2.5 py-1.5' : 'p-2.5'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-[var(--text)]">左手实时按弦</span>
          <span className="rounded-full bg-[rgb(var(--acc)/0.14)] px-2 py-0.5 text-[10px] font-bold text-[rgb(var(--acc))]">
            {statusPill}
          </span>
        </div>
        <span className="text-[10px] font-semibold text-[var(--faint)]">← 琴头 · 琴体 →</span>
      </div>

      <svg
        viewBox="0 0 380 188"
        className="mx-auto h-auto w-full select-none overflow-hidden rounded-lg"
        role="img"
        aria-label={`左手实时按弦示意图：琴头在左、琴体在右，当前${statusPill}`}
      >
        <defs>
          <filter id={`lh-drop-${uid}`} x="-12%" y="-12%" width="124%" height="128%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000000" floodOpacity="0.34" />
          </filter>
          <linearGradient id={`lh-fade-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--bg)" stopOpacity="0" />
            <stop offset="78%" stopColor="var(--bg)" stopOpacity="0" />
            <stop offset="100%" stopColor="var(--bg)" stopOpacity="0.88" />
          </linearGradient>
        </defs>

        {/* Top orientation & fret numbers */}
        <text x={8} y={13} fontSize={9.5} fontWeight={700} fill="var(--muted)">← 琴头</text>
        <text x={372} y={13} textAnchor="end" fontSize={9.5} fontWeight={700} fill="var(--muted)">琴体 →</text>
        {[0, 1, 2, 3].map((bay) => (
          <text
            key={bay}
            x={LH_NUT_X + (bay + 0.5) * LH_BAY_W}
            y={14}
            textAnchor="middle"
            fontSize={10}
            fontWeight={700}
            fill="var(--faint)"
          >
            {effectiveBaseFret + bay}品
          </text>
        ))}

        {/* Sleek Guitar Fretboard Neck (1弦 top -> 6弦 bottom) */}
        <rect
          x={LH_NUT_X}
          y={LH_NECK_TOP}
          width={LH_BAY_W * 4 + 14}
          height={68}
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
              <circle cx={ix} cy={43} r={3.5} fill="var(--gauge-tick)" />
              <circle cx={ix} cy={63} r={3.5} fill="var(--gauge-tick)" />
            </g>
          ) : (
            <circle key={`inlay-${bay}`} cx={ix} cy={53} r={3.8} fill="var(--gauge-tick)" opacity={0.35} />
          )
        })}

        {/* Nut on left + 4 fret wires */}
        <line
          x1={LH_NUT_X}
          y1={LH_NECK_TOP - 2}
          x2={LH_NUT_X}
          y2={LH_NECK_TOP + 70}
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
            y2={LH_NECK_TOP + 67}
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
                x={26}
                y={y + 3.2}
                textAnchor="middle"
                fontSize={9.5}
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
                  x1={44}
                  y1={y}
                  x2={364}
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
              cx={44}
              cy={lhStringY(targetStringIdx)}
              r={8}
              fill="none"
              stroke="var(--acc-hex)"
              strokeWidth={2}
              className="gx-contact-ripple"
            />
            <circle
              cx={44}
              cy={lhStringY(targetStringIdx)}
              r={5.5}
              fill="var(--acc-hex)"
              stroke="#ffffff"
              strokeWidth={1.3}
            />
          </g>
        )}

        {/* Subtle glowing target rings on the fretboard under the hand */}
        {[...fingerContacts.entries()].map(([fId, c]) => {
          const color = c.keep && !c.active ? '#f59e0b' : LEFT_FINGER_COLORS[fId]
          return (
            <g key={`lh-glow-${fId}`}>
              <circle cx={c.x} cy={c.y} r={10} fill={color} opacity={0.22} />
              <circle cx={c.x} cy={c.y} r={7.5} fill="none" stroke={color} strokeWidth={1.6} opacity={0.85} />
            </g>
          )
        })}

        {/* Real studio-illustrated transparent LEFT HAND — smoothly tracks, tilts & presses onto the target string/fret! */}
        <g
          style={{
            transform: `translate(${handTx.toFixed(1)}px, ${handTy.toFixed(1)}px)`,
            transition: 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <g
            key={fingerContacts.size > 0 ? `lpress-${actionKey}` : 'lrest'}
            className={fingerContacts.size > 0 ? 'gx-finger-tap' : undefined}
            filter={`url(#lh-drop-${uid})`}
          >
            <g
              style={{
                transformBox: 'view-box',
                transformOrigin: `${LH_PIVOT_X.toFixed(1)}px ${LH_PIVOT_Y.toFixed(1)}px`,
                transform: `rotate(${handRot}deg)`,
                transition: 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <image
                href="/assets/hands/left-hand.png"
                x={LH_BASE_X}
                y={LH_BASE_Y}
                width={LH_IMG_W}
                height={LH_IMG_H}
                preserveAspectRatio="xMidYMid meet"
                opacity={isOpenString ? 0.72 : 0.97}
              />

              {/* Fingertip badges locked rigidly to the real fingertips (text counter-rotated upright) */}
              {([1, 2, 3, 4] as const).map((fId) => {
                const tip = LH_TIPS[fId]
                const lx = LH_BASE_X + tip.lx
                const ly = LH_BASE_Y + tip.ly
                const wp = tipWorldPos(fId)
                const contact = fingerContacts.get(fId)
                const isAct = Boolean(contact?.active)
                const isKp = Boolean(contact?.keep && !isAct)
                const isPressed = Boolean(contact)
                const dimmed = !isPressed && (hasFocus || (activeSet !== null && !activeSet.has(fId)))
                const color = isKp ? '#f59e0b' : LEFT_FINGER_COLORS[fId]
                const distToTarget = contact ? Math.hypot(contact.x - wp.x, contact.y - wp.y) : 0
                const splitBadge = Boolean(contact && distToTarget > 12)

                if (splitBadge) {
                  return (
                    <circle
                      key={`lh-tip-${fId}`}
                      cx={lx}
                      cy={ly}
                      r={5.5}
                      fill={color}
                      fillOpacity={0.22}
                      stroke={color}
                      strokeWidth={1.5}
                    />
                  )
                }

                return (
                  <g key={`lh-tip-${fId}`} opacity={dimmed ? 0.62 : 1}>
                    {isAct && (
                      <circle
                        key={`lrip-${fId}-${actionKey}`}
                        cx={lx}
                        cy={ly}
                        r={10}
                        fill="none"
                        stroke={color}
                        strokeWidth={2.4}
                        className="gx-contact-ripple"
                      />
                    )}
                    <circle
                      cx={lx}
                      cy={ly}
                      r={isPressed ? (isAct ? 9.2 : 8.2) : 6.2}
                      fill={isPressed || !hasFocus ? color : 'rgba(28, 32, 42, 0.72)'}
                      stroke={isPressed ? '#ffffff' : color}
                      strokeWidth={isPressed ? 1.9 : 1.2}
                    />
                    <text
                      x={lx}
                      y={ly + (isPressed ? 3.2 : 2.7)}
                      textAnchor="middle"
                      fontSize={isPressed ? 9.8 : 7.8}
                      fontWeight={800}
                      fill="#ffffff"
                      transform={handRot !== 0 ? `rotate(${-handRot} ${lx} ${ly})` : undefined}
                    >
                      {fId}
                    </text>
                    {isKp && (
                      <g transform={handRot !== 0 ? `rotate(${-handRot} ${lx} ${ly})` : undefined}>
                        <circle cx={lx + 8.5} cy={ly - 8.5} r={5.5} fill="#f59e0b" stroke="#ffffff" strokeWidth={1} />
                        <text x={lx + 8.5} y={ly - 6} textAnchor="middle" fontSize={7} fontWeight={800} fill="#ffffff">留</text>
                      </g>
                    )}
                  </g>
                )
              })}

              {/* Subtle Thumb T badge locked to the real thumb pad */}
              {(() => {
                const tx = LH_BASE_X + LH_TIPS.T.lx
                const ty = LH_BASE_Y + LH_TIPS.T.ly
                return (
                  <g opacity={0.72}>
                    <circle cx={tx} cy={ty} r={5.8} fill="rgba(28, 32, 42, 0.72)" stroke={LEFT_THUMB_COLOR} strokeWidth={1.2} />
                    <text
                      x={tx}
                      y={ty + 2.5}
                      textAnchor="middle"
                      fontSize={7.5}
                      fontWeight={800}
                      fill="#e2e8f0"
                      transform={handRot !== 0 ? `rotate(${-handRot} ${tx} ${ty})` : undefined}
                    >
                      T
                    </text>
                  </g>
                )
              })()}
            </g>
          </g>
        </g>

        {/* Exact fretboard contact badges when a chord finger sits slightly apart from neutral hand spacing */}
        {[...fingerContacts.entries()].map(([fId, contact]) => {
          const wp = tipWorldPos(fId)
          const distToTarget = Math.hypot(contact.x - wp.x, contact.y - wp.y)
          if (distToTarget <= 12) return null
          const isAct = Boolean(contact.active)
          const isKp = Boolean(contact.keep && !isAct)
          const color = isKp ? '#f59e0b' : LEFT_FINGER_COLORS[fId]
          return (
            <g key={`lh-chord-dot-${fId}`}>
              <line
                x1={wp.x}
                y1={wp.y}
                x2={contact.x}
                y2={contact.y}
                stroke={color}
                strokeWidth={1.5}
                strokeDasharray="2.5 2.5"
                opacity={0.75}
              />
              {isAct && (
                <circle
                  key={`lcrip-${fId}-${actionKey}`}
                  cx={contact.x}
                  cy={contact.y}
                  r={10}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.4}
                  className="gx-contact-ripple"
                />
              )}
              <circle
                cx={contact.x}
                cy={contact.y}
                r={isAct ? 9.2 : 8.2}
                fill={color}
                stroke="#ffffff"
                strokeWidth={1.8}
              />
              <text
                x={contact.x}
                y={contact.y + 3.2}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={800}
                fill="#ffffff"
              >
                {fId}
              </text>
            </g>
          )
        })}

        {/* Soft bottom vignette so the entering wrist blends naturally into the card edge */}
        <rect x={0} y={148} width={380} height={40} fill={`url(#lh-fade-${uid})`} pointerEvents="none" />
      </svg>
    </div>
  )
}

export interface RightHandDiagramProps {
  mode?: RightHandMode
  activeFingers?: string[] | null
  activeRightFingers?: string[] | null
  highlightFinger?: string | null
  highlightRightFinger?: string | null
  /** 0 = 6弦 E (top) .. 5 = 1弦 e (bottom) */
  targetStringIdx?: number | null
  strokeDir?: 'down' | 'up' | null
  actionKey?: string | number
  compact?: boolean
}

const RH_STRING_TOP = 64
const RH_STRING_GAP = 16
const rhStringY = (stringIdx: number) => RH_STRING_TOP + stringIdx * RH_STRING_GAP

const RH_STRING_ROWS = [
  { stringIdx: 0, label: '6E', width: 2.8 },
  { stringIdx: 1, label: '5A', width: 2.4 },
  { stringIdx: 2, label: '4D', width: 2.1 },
  { stringIdx: 3, label: '3G', width: 1.75 },
  { stringIdx: 4, label: '2B', width: 1.4 },
  { stringIdx: 5, label: '1e', width: 1.1 },
] as const

// Real transparent PNG `/assets/hands/right-hand.png` (520x566) rendered at 198x216
// Anchored to the top-right edge so the wrist NEVER detaches or shows a cut edge!
const RH_IMG_W = 198
const RH_IMG_H = Math.round(RH_IMG_W * (566 / 520)) // 216
const RH_BASE_X = 188
const RH_BASE_Y = -52

const RH_TIPS: Record<'p' | 'i' | 'm' | 'a', { lx: number; ly: number }> = {
  p: { lx: RH_IMG_W * 0.065, ly: RH_IMG_H * 0.515 },
  i: { lx: RH_IMG_W * 0.205, ly: RH_IMG_H * 0.855 },
  m: { lx: RH_IMG_W * 0.325, ly: RH_IMG_H * 0.945 },
  a: { lx: RH_IMG_W * 0.465, ly: RH_IMG_H * 0.935 },
}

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

  const isDimmed = (id: string) => {
    if (activeSet === null) return false
    if (mode === 'pick' && (id === 'p' || id === 'i')) return false
    return !activeSet.has(id)
  }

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

  // Compute live shift (handTx, handTy) so the active real fingertip (or pick)
  // lands DIRECTLY ON the target vibrating string while the wrist stays anchored off top-right!
  let handTy = 0
  if (mode === 'pick' && targetStringIdx !== null) {
    const pickLocalY = (RH_TIPS.p.ly + RH_TIPS.i.ly) * 0.5
    handTy = clamp(rhStringY(targetStringIdx) - (RH_BASE_Y + pickLocalY), -46, 42)
  } else if (mode !== 'strum' && highlight && highlight in RH_TIPS) {
    const tip = RH_TIPS[highlight as 'p' | 'i' | 'm' | 'a']
    const defaultStr = highlight === 'p' ? 0 : highlight === 'i' ? 3 : highlight === 'm' ? 4 : 5
    const sIdx = targetStringIdx !== null ? targetStringIdx : defaultStr
    handTy = clamp(rhStringY(sIdx) - (RH_BASE_Y + tip.ly), -46, 42)
  }
  const handTx = Math.max(0, handTy * 0.42)
  const hasRightFocus = mode !== 'strum' && Boolean(highlight && highlight in RH_TIPS)

  const strokeAnimClass =
    mode === 'strum'
      ? strokeDir === 'up'
        ? 'gx-strum-up'
        : 'gx-strum-down'
      : mode === 'pick'
        ? pickDir === 'up'
          ? 'gx-pluck-up'
          : 'gx-pluck-down'
        : highlight === 'p'
          ? 'gx-pluck-down'
          : highlight === 'i' || highlight === 'm' || highlight === 'a'
            ? 'gx-pluck-up'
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

  const pickX = RH_BASE_X + (RH_TIPS.p.lx + RH_TIPS.i.lx) * 0.52
  const pickY = RH_BASE_Y + (RH_TIPS.p.ly + RH_TIPS.i.ly) * 0.5

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 ${
        compact ? 'px-2.5 py-1.5' : 'p-2.5'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-[var(--text)]">右手实时拨弦</span>
          <span className="rounded-full bg-[rgb(var(--acc)/0.14)] px-2 py-0.5 text-[10px] font-bold text-[rgb(var(--acc))]">
            {statusPill}
          </span>
        </div>
        <span className="text-[10px] font-semibold text-[var(--faint)]">← 琴头 · 琴桥 →</span>
      </div>

      <svg
        viewBox="0 0 380 188"
        className="mx-auto h-auto w-full select-none overflow-hidden rounded-lg"
        role="img"
        aria-label={`右手实时拨弦示意图：琴头在左、琴桥在右，上方6弦最粗、下方1弦最细，当前${statusPill}`}
      >
        <defs>
          <radialGradient id={`rh-hole-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#09090b" stopOpacity="0.52" />
            <stop offset="82%" stopColor="#18181b" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#18181b" stopOpacity="0" />
          </radialGradient>
          <filter id={`rh-drop-${uid}`} x="-12%" y="-12%" width="124%" height="128%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#000000" floodOpacity="0.36" />
          </filter>
        </defs>

        {/* Guitar body + acoustic soundhole rosette */}
        <rect x={14} y={52} width={352} height={106} rx={12} fill="var(--fret-wood)" opacity={0.48} stroke="var(--border)" />
        <circle cx={180} cy={105} r={48} fill={`url(#rh-hole-${uid})`} />
        <circle cx={180} cy={105} r={46} fill="none" stroke="var(--border2)" strokeWidth={1.6} opacity={0.55} />
        <circle cx={180} cy={105} r={41} fill="none" stroke="var(--border)" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.45} />

        {/* Orientation strip */}
        <text x={16} y={45} fontSize={9.5} fontWeight={700} fill="var(--muted)">← 琴头</text>
        <text x={364} y={45} textAnchor="end" fontSize={9.5} fontWeight={700} fill="var(--muted)">琴桥 →</text>

        {/* 6 Horizontal Vibrating Strings (top = 6E thickest .. bottom = 1e thinnest) */}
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
                  x1={22}
                  y1={y}
                  x2={328}
                  y2={y}
                  stroke={isStrActive ? activeColor : 'var(--string-metal)'}
                  strokeWidth={isStrActive ? row.width + 1.1 : row.width}
                  strokeLinecap="round"
                  opacity={isStrActive ? 1 : 0.72}
                />
              </g>
              <text
                x={336}
                y={y + 3.5}
                fontSize={9.5}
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
                  d="M174 148 C156 128 156 110 172 96"
                  fill="none"
                  stroke="var(--acc-hex)"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
                <polygon points="163,99 178,90 176,107" fill="var(--acc-hex)" />
              </>
            ) : (
              <>
                <path
                  d="M168 58 C150 88 150 120 170 148"
                  fill="none"
                  stroke="var(--acc-hex)"
                  strokeWidth={4.5}
                  strokeLinecap="round"
                />
                <polygon points="160,142 176,154 176,136" fill="var(--acc-hex)" />
              </>
            )}
          </g>
        )}

        {/* Real studio-illustrated transparent RIGHT HAND — smoothly tracks target string & plucks live! */}
        <g
          style={{
            transform: `translate(${handTx.toFixed(1)}px, ${handTy.toFixed(1)}px)`,
            transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <g
            key={strokeAnimClass ? `rstroke-${highlight ?? mode}-${pickStr}-${actionKey}` : 'rrest'}
            className={strokeAnimClass}
            filter={`url(#rh-drop-${uid})`}
          >
            <image
              href="/assets/hands/right-hand.png"
              x={RH_BASE_X}
              y={RH_BASE_Y}
              width={RH_IMG_W}
              height={RH_IMG_H}
              preserveAspectRatio="xMidYMid meet"
            />

            {/* p / i / m / a badges anchored directly on the real human fingertips */}
            {(['p', 'i', 'm', 'a'] as const).map((id) => {
              const tip = RH_TIPS[id]
              const cx = RH_BASE_X + tip.lx
              const cy = RH_BASE_Y + tip.ly
              const isAct = highlight === id && mode !== 'strum'
              const dimmed = isDimmed(id) || (hasRightFocus && !isAct)
              const color = RIGHT_FINGER_COLORS[id]
              return (
                <g key={`rh-tip-${id}`} opacity={dimmed ? 0.68 : 1}>
                  {isAct && (
                    <circle
                      key={`rrip-${id}-${actionKey}`}
                      cx={cx}
                      cy={cy}
                      r={10}
                      fill="none"
                      stroke={color}
                      strokeWidth={2.4}
                      className="gx-contact-ripple"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isAct ? 9.2 : 6.4}
                    fill={isAct || !hasRightFocus ? color : 'rgba(28, 32, 42, 0.76)'}
                    stroke={isAct ? '#ffffff' : color}
                    strokeWidth={isAct ? 2 : 1.3}
                  />
                  <text
                    x={cx}
                    y={cy + (isAct ? 3.2 : 2.7)}
                    textAnchor="middle"
                    fontSize={isAct ? 10 : 7.8}
                    fontWeight={800}
                    fill="#ffffff"
                  >
                    {id}
                  </text>
                </g>
              )
            })}

            {/* Tortoiseshell Guitar Pick gripped between p & i in pick mode */}
            {mode === 'pick' && (
              <g>
                <path
                  d={`M${pickX - 9} ${pickY - 12} C${pickX - 2} ${pickY - 13} ${pickX + 6} ${pickY - 13} ${pickX + 9} ${pickY - 5} L${pickX} ${pickY + 9} L${pickX - 9} ${pickY - 5} Z`}
                  fill="#d97706"
                  stroke="#fef3c7"
                  strokeWidth={1.3}
                />
                <text x={pickX} y={pickY - 1} textAnchor="middle" fontSize={9} fontWeight={900} fill="#ffffff">
                  {pickDir === 'up' ? '↑' : '↓'}
                </text>
              </g>
            )}
          </g>
        </g>

        {/* Bottom legend inside SVG */}
        <text x={16} y={176} fontSize={9} fill="var(--faint)">
          俯视实弹（上方6弦最粗 · 下方1弦最细）
        </text>
        <text x={364} y={176} textAnchor="end" fontSize={9} fontWeight={600} fill="var(--muted)">
          p 6/5/4 · i 3 · m 2 · a 1
        </text>
      </svg>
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
    <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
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
