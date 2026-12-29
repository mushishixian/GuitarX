import type { ChordShape } from '@/beginner/lessons'

export type StringCheckState = 'ok' | 'muted' | 'wrong'

interface ChordDiagramProps {
  chord: ChordShape
  /** 0 = 6弦 ... 5 = 1弦 */
  activeStringIdx?: number | null
  stringStates?: Partial<Record<number, StringCheckState>>
  /** Strings that stay anchored when switching chords (e.g. Am <-> C). */
  anchorStrings?: number[]
  highlighted?: boolean
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
  compact?: boolean
  showLegend?: boolean
  className?: string
}

const FINGER_COLORS: Record<number, string> = {
  1: '#0284c7', // sky: 食指
  2: '#7c3aed', // violet: 中指
  3: '#ea580c', // orange: 无名指
  4: '#e11d48', // rose: 小指
}

const FINGER_LEGEND = [
  { id: 1, label: '1 食指' },
  { id: 2, label: '2 中指' },
  { id: 3, label: '3 无名指' },
  { id: 4, label: '4 小指' },
] as const

export default function ChordDiagram({
  chord,
  activeStringIdx = null,
  stringStates,
  anchorStrings,
  highlighted = false,
  size,
  compact = false,
  showLegend = false,
  className = '',
}: ChordDiagramProps) {
  const resolvedSize = size ?? (compact ? 'sm' : 'md')
  const widthClass =
    resolvedSize === 'sm'
      ? 'w-44'
      : resolvedSize === 'md'
        ? 'w-64'
        : resolvedSize === 'lg'
          ? 'w-full max-w-[400px]'
          : resolvedSize === 'xl'
            ? 'w-full max-w-[660px]'
            : 'w-full'
  const isLarge = resolvedSize === 'lg' || resolvedSize === 'xl' || resolvedSize === 'full'

  // Horizontal layout matching Fretboard.tsx 1:1: ← 琴头 (nut) on the LEFT,
  // 琴体 → on the RIGHT. Top row = 1弦 e (stringIdx 5, thinnest),
  // bottom row = 6弦 E (stringIdx 0, thickest); displayRow = 5 - stringIdx.
  const W = 264
  const H = 176
  const nutX = 58
  const right = 250
  const woodTop = 36
  const firstRowY = 48
  const rowGap = 21.5
  const bottomRowY = firstRowY + 5 * rowGap
  const fretsCount = 4
  const fretWidth = (right - nutX) / fretsCount
  const rowY = (displayRow: number) => firstRowY + displayRow * rowGap
  const displayRowOf = (stringIdx: number) => 5 - stringIdx
  const fretCenterX = (fret: number) => nutX + (fret - 0.5) * fretWidth
  const markerX = 36
  const anchorSet = new Set(anchorStrings ?? [])

  return (
    <div
      className={`inline-flex flex-col items-center rounded-2xl border transition-all ${
        isLarge ? 'p-4 sm:p-5' : 'p-3'
      } ${
        highlighted
          ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.08)] shadow-md'
          : 'border-[var(--border)] bg-[var(--sunken)]/50'
      } ${widthClass} ${className}`}
    >
      <div className="mb-1.5 flex items-center gap-2">
        <span
          className={`font-bold ${
            resolvedSize === 'xl' || resolvedSize === 'full'
              ? 'text-2xl'
              : resolvedSize === 'lg'
                ? 'text-xl'
                : resolvedSize === 'sm'
                  ? 'text-sm'
                  : 'text-base'
          }`}
        >
          {chord.name}
        </span>
        {anchorSet.size > 0 && (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
            保留指
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none"
        aria-label={`${chord.name} 和弦图：琴头在左、琴体在右，上弦枕在最左，1品在最左、品格编号越大越靠琴体，顶部是1弦、最下面是6弦`}
      >
        {/* Orientation bar: ← 琴头 on the left, 琴体 → on the right */}
        <text x={4} y={13} fontSize={11} fontWeight={700} fill="var(--muted)">
          ← 琴头
        </text>
        <text x={W - 4} y={13} textAnchor="end" fontSize={11} fontWeight={700} fill="var(--muted)">
          琴体 →
        </text>

        {/* Fret numbers 1..4 along the top, left (low frets) → right (toward body) */}
        {Array.from({ length: fretsCount }, (_, i) => (
          <text
            key={`fret-${i + 1}`}
            x={fretCenterX(i + 1)}
            y={29}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="var(--gauge-label)"
          >
            {i + 1}品
          </text>
        ))}

        {/* Fretboard wood background */}
        <rect
          x={nutX}
          y={woodTop}
          width={right - nutX}
          height={bottomRowY + 12 - woodTop}
          rx={5}
          fill="var(--fret-wood)"
        />

        {/* Active string horizontal band highlight */}
        {activeStringIdx !== null && activeStringIdx >= 0 && activeStringIdx <= 5 && (
          <rect
            x={46}
            y={rowY(displayRowOf(activeStringIdx)) - 9.5}
            width={right - 46 + 4}
            height={19}
            rx={7}
            fill="var(--acc-hex)"
            opacity={0.16}
          />
        )}

        {/* Nut (上弦枕): thick vertical bar on the LEFT end */}
        <line
          x1={nutX}
          y1={woodTop}
          x2={nutX}
          y2={bottomRowY + 12}
          stroke="var(--nut-fill)"
          strokeWidth={5.5}
          strokeLinecap="round"
        />

        {/* Fret wires (vertical lines, fret 1 leftmost → fret 4 toward the body) */}
        {Array.from({ length: fretsCount }, (_, i) => {
          const x = nutX + (i + 1) * fretWidth
          return (
            <line
              key={`wire-${i + 1}`}
              x1={x}
              y1={woodTop}
              x2={x}
              y2={bottomRowY + 12}
              stroke="var(--fret-wire)"
              strokeWidth={1.5}
            />
          )
        })}

        {/* Horizontal strings: displayRow 0 = 1弦 e (thinnest) → 5 = 6弦 E (thickest) */}
        {Array.from({ length: 6 }, (_, displayRow) => {
          const s = 5 - displayRow
          const st = stringStates?.[s]
          const isTarget = activeStringIdx === s
          const stroke =
            st === 'ok'
              ? '#10b981'
              : st === 'muted'
                ? '#f59e0b'
                : st === 'wrong'
                  ? '#ef4444'
                  : isTarget
                    ? 'var(--acc-hex)'
                    : 'var(--string-metal)'
          const baseWidth = 1.15 + displayRow * 0.34
          return (
            <line
              key={s}
              x1={50}
              y1={rowY(displayRow)}
              x2={right}
              y2={rowY(displayRow)}
              stroke={stroke}
              strokeWidth={isTarget || st ? Math.max(2.2, baseWidth) : baseWidth}
              opacity={isTarget || st ? 1 : 0.85}
            />
          )
        })}

        {/* Left of the nut: string numbers (1 top → 6 bottom) + × / ○ markers per row */}
        {Array.from({ length: 6 }, (_, displayRow) => {
          const s = 5 - displayRow
          const isTarget = activeStringIdx === s
          return (
            <text
              key={`snum-${s}`}
              x={14}
              y={rowY(displayRow) + 4.5}
              textAnchor="middle"
              fontSize={12.5}
              fontWeight={isTarget ? '800' : '600'}
              fill={isTarget ? 'var(--acc-hex)' : 'var(--faint)'}
            >
              {displayRow + 1}
            </text>
          )
        })}
        {chord.frets.map((fret, s) => {
          const cy = rowY(displayRowOf(s))
          const st = stringStates?.[s]
          const isTarget = activeStringIdx === s
          if (fret === null) {
            return (
              <text
                key={`marker-${s}`}
                x={markerX}
                y={cy + 5}
                textAnchor="middle"
                fontSize={14}
                fontWeight="700"
                fill="var(--faint)"
              >
                ×
              </text>
            )
          }
          if (fret === 0) {
            const color =
              st === 'ok'
                ? '#10b981'
                : st === 'muted'
                  ? '#f59e0b'
                  : st === 'wrong'
                    ? '#ef4444'
                    : isTarget
                      ? 'var(--acc-hex)'
                      : 'var(--gauge-label)'
            return (
              <circle
                key={`marker-${s}`}
                cx={markerX}
                cy={cy}
                r={5.5}
                fill={st ? color : 'none'}
                stroke={color}
                strokeWidth={2.2}
              />
            )
          }
          return null
        })}

        {/* Fretted dots with color-coded finger badges */}
        {chord.frets.map((fret, s) => {
          if (fret === null || fret === 0) return null
          const cx = fretCenterX(fret)
          const cy = rowY(displayRowOf(s))
          const finger = chord.fingers[s]
          const st = stringStates?.[s]
          const isAnchor = anchorSet.has(s)
          const isTarget = activeStringIdx === s
          const fill =
            st === 'ok'
              ? '#10b981'
              : st === 'muted'
                ? '#f59e0b'
                : st === 'wrong'
                  ? '#ef4444'
                  : isAnchor
                    ? '#f59e0b'
                    : (finger && FINGER_COLORS[finger]) || 'var(--acc-hex)'
          return (
            <g key={`dot-${s}`}>
              {isTarget && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={13}
                  fill="none"
                  stroke="var(--acc-hex)"
                  strokeWidth={2.2}
                  className="gx-pulse-ring"
                />
              )}
              <circle cx={cx} cy={cy} r={9.2} fill={fill} stroke="#ffffff" strokeWidth={1.3} />
              {finger !== null && (
                <text
                  x={cx}
                  y={cy + 3.8}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight="800"
                  fill="#ffffff"
                >
                  {finger}
                </text>
              )}
            </g>
          )
        })}
      </svg>

      {showLegend && (
        <div
          className={`mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 ${isLarge ? 'text-sm' : 'text-xs'} text-[var(--muted)]`}
        >
          {FINGER_LEGEND.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1">
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: FINGER_COLORS[f.id] }}
                aria-hidden
              />
              {f.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
