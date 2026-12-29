import { DISPLAY_LABELS, leftFingerFor, midiToPcName, type PracticeNote } from '@/beginner/lessons'

export type LabelMode = 'note' | 'fret' | 'none'

export interface DetectedMarker {
  stringIdx: number
  fret: number
  label: string
  state: 'correct' | 'wrong' | 'free'
}

interface FretboardProps {
  notes: PracticeNote[]
  targetIdx: number
  doneCount: number
  /** Indices currently highlighted during teacher demo; empty = follow mode. */
  activeIdxs: number[]
  labelMode: LabelMode
  showRightFinger: boolean
  showLeftFinger: boolean
  detectedPositions?: DetectedMarker[]
  /** Optional indices flagged wrong/muted after an attempt. */
  errorIdxs?: Set<number>
  /** Optional indices flagged for fret buzz / string bleed noise. */
  buzzIdxs?: Set<number>
  /** Optional max fret shown (default 12). */
  maxFret?: number
}

export default function Fretboard({
  notes,
  targetIdx,
  doneCount,
  activeIdxs,
  labelMode,
  showRightFinger,
  showLeftFinger,
  detectedPositions,
  errorIdxs,
  buzzIdxs,
  maxFret = 12,
}: FretboardProps) {
  const W = 860
  const H = 338
  const labelX = 48
  const openColX = 76
  const nutX = 104
  const right = W - 20
  const top = 58
  const rowGap = (H - top - 34) / 5
  const fretWidth = (right - nutX) / maxFret

  const noteX = (fret: number) => (fret === 0 ? openColX : nutX + (fret - 0.5) * fretWidth)
  const fretLineX = (fret: number) => nutX + fret * fretWidth
  const rowY = (displayRow: number) => top + displayRow * rowGap
  const displayRowOf = (stringIdx: number) => 5 - stringIdx

  const seenKeyState = new Map<
    string,
    { note: PracticeNote; idx: number; isTarget: boolean; isDone: boolean; isError: boolean; isBuzz: boolean }
  >()
  notes.forEach((note, i) => {
    const isTarget = activeIdxs.length > 0 ? activeIdxs.includes(i) : i === targetIdx
    const isDone = activeIdxs.length === 0 && i < doneCount
    const isError = errorIdxs?.has(i) ?? false
    const isBuzz = !isError && (buzzIdxs?.has(i) ?? false)
    const key = `${note.stringIdx}-${note.fret}`
    const prev = seenKeyState.get(key)
    const priority = (s: { isTarget: boolean; isError: boolean; isBuzz: boolean; isDone: boolean }) =>
      s.isTarget ? 4 : s.isError ? 3 : s.isBuzz ? 2 : !s.isDone ? 1 : 0
    if (!prev || priority({ isTarget, isError, isBuzz, isDone }) > priority(prev)) {
      seenKeyState.set(key, { note, idx: i, isTarget, isDone, isError, isBuzz })
    }
  })

  const inlayFrets = [3, 5, 7, 9, 12].filter((f) => f <= maxFret)

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full select-none"
      aria-label="吉他指板：琴头在左、琴体在右，上弦枕在最左，空弦在上弦枕左侧，品格编号从左1品向右递增"
    >
      {/* Orientation cues: ← 琴头 above the open-string/nut area, 琴体 → above the rightmost fret */}
      <text
        x={openColX}
        y={16}
        textAnchor="middle"
        fontSize={12}
        fontWeight={700}
        fill="var(--muted)"
      >
        ← 琴头
      </text>
      <text
        x={noteX(maxFret)}
        y={16}
        textAnchor="middle"
        fontSize={12}
        fontWeight={700}
        fill="var(--muted)"
      >
        琴体 →
      </text>

      {/* Fretboard wood surface */}
      <rect
        x={nutX}
        y={top - 10}
        width={right - nutX}
        height={5 * rowGap + 20}
        rx={8}
        fill="var(--fret-wood)"
        stroke="var(--border2)"
        strokeWidth={1.2}
      />

      {/* Open string column subtle track */}
      <rect
        x={openColX - 18}
        y={top - 10}
        width={36}
        height={5 * rowGap + 20}
        rx={8}
        fill="var(--sunken)"
        opacity={0.55}
      />

      {/* Headstock/nut cue: caps extending the nut bar beyond the wood top/bottom edges */}
      <rect x={nutX - 3.5} y={top - 16} width={7} height={9} rx={2} fill="var(--nut-fill)" />
      <rect x={nutX - 3.5} y={top + 5 * rowGap + 7} width={7} height={9} rx={2} fill="var(--nut-fill)" />

      {/* Fret wires & fret numbers */}
      <text
        x={openColX}
        y={top - 18}
        textAnchor="middle"
        fontSize="12"
        fontWeight="600"
        fill="var(--gauge-label)"
      >
        空弦
      </text>
      {Array.from({ length: maxFret + 1 }, (_, fret) => (
        <g key={fret}>
          <line
            x1={fretLineX(fret)}
            y1={top - 10}
            x2={fretLineX(fret)}
            y2={top + 5 * rowGap + 10}
            stroke={fret === 0 ? 'var(--nut-fill)' : 'var(--fret-wire)'}
            strokeWidth={fret === 0 ? 6 : 1.5}
            strokeLinecap={fret === 0 ? 'round' : 'butt'}
          />
          {fret > 0 && (
            <text
              x={noteX(fret)}
              y={top - 18}
              textAnchor="middle"
              fontSize="13"
              fontWeight="600"
              fill="var(--gauge-label)"
            >
              {fret}
            </text>
          )}
        </g>
      ))}

      {/* Position markers (inlays) */}
      {inlayFrets.map((fret) =>
        fret === 12 ? (
          <g key={fret} opacity={0.45}>
            <circle cx={noteX(fret)} cy={rowY(1.5)} r="6" fill="var(--gauge-tick)" />
            <circle cx={noteX(fret)} cy={rowY(3.5)} r="6" fill="var(--gauge-tick)" />
          </g>
        ) : (
          <circle
            key={fret}
            cx={noteX(fret)}
            cy={rowY(2.5)}
            r="6"
            fill="var(--gauge-tick)"
            opacity={0.45}
          />
        ),
      )}

      {/* Strings (graduated thickness 1.1 -> 3.1) */}
      {DISPLAY_LABELS.map((label, row) => (
        <g key={row}>
          <line
            x1={openColX - 12}
            y1={rowY(row)}
            x2={right}
            y2={rowY(row)}
            stroke="var(--string-metal)"
            strokeWidth={1.1 + row * 0.4}
            opacity={0.78}
          />
          <rect
            x={6}
            y={rowY(row) - 11}
            width={44}
            height={22}
            rx={6}
            fill="var(--sunken)"
            stroke="var(--border)"
            strokeWidth={1}
          />
          <text
            x={labelX - 20}
            y={rowY(row) + 4.5}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="var(--text)"
          >
            {row + 1}·{label}
          </text>
        </g>
      ))}

      {/* Exercise notes (deduplicated by position) */}
      {[...seenKeyState.values()].map(({ note, idx, isTarget, isDone, isError, isBuzz }) => {
        const cx = noteX(note.fret)
        const cy = rowY(displayRowOf(note.stringIdx))
        const fill = isError
          ? '#ef4444'
          : isBuzz && !isTarget
            ? '#f59e0b'
            : isDone && !isTarget
              ? '#10b981'
              : 'var(--acc-hex)'
        const r = isTarget ? 21 : 14
        const lf = leftFingerFor(note, notes)
        return (
          <g key={`${note.stringIdx}-${note.fret}-${idx}`}>
            {isTarget && (
              <circle
                cx={cx}
                cy={cy}
                r="28"
                fill="none"
                stroke="var(--acc-hex)"
                strokeWidth="2.5"
                className="gx-pulse-ring"
              />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={r}
              style={{ fill }}
              opacity={isTarget ? 1 : isError || isBuzz ? 0.95 : isDone ? 0.55 : 0.25}
              stroke={isTarget ? '#ffffff' : undefined}
              strokeWidth={isTarget ? 2.5 : undefined}
            />
            {labelMode !== 'none' && (
              <text
                x={cx}
                y={cy + 5}
                textAnchor="middle"
                fontSize={isTarget ? 15 : 12}
                fontWeight={isTarget ? '800' : '600'}
                fill="#ffffff"
                opacity={isTarget || isDone || isError || isBuzz ? 1 : 0.9}
              >
                {labelMode === 'note' ? midiToPcName(note.midi) : note.fret}
              </text>
            )}
            {/* Non-overlapping left-hand finger pill (top-left of target) */}
            {showLeftFinger && lf !== null && isTarget && (
              <g>
                <circle
                  cx={cx - 17}
                  cy={cy - 15}
                  r="9.5"
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
                <text
                  x={cx - 17}
                  y={cy - 11.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="#ffffff"
                >
                  {lf}
                </text>
              </g>
            )}
            {/* Non-overlapping right-hand finger pill (top-right of target) */}
            {showRightFinger && note.finger && isTarget && (
              <g>
                <circle
                  cx={cx + 17}
                  cy={cy - 15}
                  r="9.5"
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
                <text
                  x={cx + 17}
                  y={cy - 11.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="#ffffff"
                >
                  {note.finger}
                </text>
              </g>
            )}
          </g>
        )
      })}

      {/* Live detected pitch markers */}
      {(detectedPositions ?? []).map((p, i) => (
        <g key={`det-${p.stringIdx}-${p.fret}-${i}`}>
          <circle
            cx={noteX(p.fret)}
            cy={rowY(displayRowOf(p.stringIdx))}
            r="12"
            fill={p.state === 'correct' ? '#10b981' : p.state === 'wrong' ? '#ef4444' : '#f59e0b'}
            stroke="#ffffff"
            strokeWidth="2"
          />
          <text
            x={noteX(p.fret)}
            y={rowY(displayRowOf(p.stringIdx)) + 4}
            textAnchor="middle"
            fontSize="10"
            fontWeight="800"
            fill="#ffffff"
          >
            {p.label.replace(/\d+$/, '')}
          </text>
        </g>
      ))}
    </svg>
  )
}
