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
  size?: 'sm' | 'md' | 'lg'
  compact?: boolean
  showLegend?: boolean
}

const FINGER_COLORS: Record<number, string> = {
  1: '#0284c7', // sky: 食指
  2: '#7c3aed', // violet: 中指
  3: '#ea580c', // orange: 无名指
  4: '#e11d48', // rose: 小指
}

export default function ChordDiagram({
  chord,
  activeStringIdx = null,
  stringStates,
  anchorStrings,
  highlighted = false,
  size,
  compact = false,
  showLegend = false,
}: ChordDiagramProps) {
  const resolvedSize = size ?? (compact ? 'sm' : 'md')
  const widthClass =
    resolvedSize === 'sm' ? 'w-32' : resolvedSize === 'lg' ? 'w-56' : 'w-44'

  const W = 160
  const H = 186
  const left = 24
  const right = 136
  const top = 36
  const fretGap = 28
  const fretsCount = 4
  const bottom = top + fretsCount * fretGap
  const colGap = (right - left) / 5
  const xOf = (s: number) => left + s * colGap
  const anchorSet = new Set(anchorStrings ?? [])

  return (
    <div
      className={`inline-flex flex-col items-center rounded-2xl border p-3 transition-all ${
        highlighted
          ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.08)] shadow-md'
          : 'border-[var(--border)] bg-[var(--sunken)]/50'
      } ${widthClass}`}
    >
      <div className="mb-1 flex items-center gap-1.5">
        <span className={`font-bold ${resolvedSize === 'lg' ? 'text-xl' : resolvedSize === 'sm' ? 'text-sm' : 'text-base'}`}>
          {chord.name}
        </span>
        {anchorSet.size > 0 && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
            保留指
          </span>
        )}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none" aria-label={`${chord.name} 和弦图`}>
        {/* Fretboard wood background */}
        <rect
          x={left}
          y={top}
          width={right - left}
          height={fretsCount * fretGap}
          rx={3}
          fill="var(--fret-wood)"
        />

        {/* Active string column highlight */}
        {activeStringIdx !== null && activeStringIdx >= 0 && activeStringIdx <= 5 && (
          <rect
            x={xOf(activeStringIdx) - 9}
            y={top - 20}
            width={18}
            height={fretsCount * fretGap + 28}
            rx={6}
            fill="var(--acc-hex)"
            opacity={0.16}
          />
        )}

        {/* Nut */}
        <line
          x1={left - 1}
          y1={top}
          x2={right + 1}
          y2={top}
          stroke="var(--nut-fill)"
          strokeWidth={5}
          strokeLinecap="round"
        />

        {/* Fret horizontal lines */}
        {Array.from({ length: fretsCount }, (_, i) => {
          const y = top + (i + 1) * fretGap
          return (
            <line
              key={i}
              x1={left}
              y1={y}
              x2={right}
              y2={y}
              stroke="var(--fret-wire)"
              strokeWidth={1.4}
            />
          )
        })}

        {/* Vertical strings (0 = 6弦 left ... 5 = 1弦 right) */}
        {Array.from({ length: 6 }, (_, s) => {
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
          return (
            <line
              key={s}
              x1={xOf(s)}
              y1={top}
              x2={xOf(s)}
              y2={bottom}
              stroke={stroke}
              strokeWidth={isTarget || st ? 2.4 : 1.1 + (5 - s) * 0.18}
              opacity={isTarget || st ? 1 : 0.8}
            />
          )
        })}

        {/* Top X / O markers */}
        {chord.frets.map((fret, s) => {
          const cx = xOf(s)
          const st = stringStates?.[s]
          const isTarget = activeStringIdx === s
          if (fret === null) {
            return (
              <text
                key={`top-${s}`}
                x={cx}
                y={top - 10}
                textAnchor="middle"
                fontSize="13"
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
                key={`top-${s}`}
                cx={cx}
                cy={top - 14}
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
          const cx = xOf(s)
          const cy = top + (fret - 0.5) * fretGap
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
                  strokeWidth={2}
                  className="gx-pulse-ring"
                />
              )}
              <circle cx={cx} cy={cy} r={10} fill={fill} stroke="#ffffff" strokeWidth={1.2} />
              {finger !== null && (
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight="800"
                  fill="#ffffff"
                >
                  {finger}
                </text>
              )}
            </g>
          )
        })}

        {/* String number footer: 6 5 4 3 2 1 */}
        {Array.from({ length: 6 }, (_, s) => (
          <text
            key={`lbl-${s}`}
            x={xOf(s)}
            y={bottom + 18}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight={activeStringIdx === s ? '800' : '600'}
            fill={activeStringIdx === s ? 'var(--acc-hex)' : 'var(--faint)'}
          >
            {6 - s}
          </text>
        ))}
      </svg>

      {showLegend && (
        <p className="mt-1 text-[10px] text-[var(--faint)]">1食 · 2中 · 3无名 · 4小</p>
      )}
    </div>
  )
}
