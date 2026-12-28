import { useEffect, useRef } from 'react'

import { beatOf, type PracticeNote, type StrumBeat } from '@/beginner/lessons'

interface TabStaffProps {
  notes: PracticeNote[]
  activeIdx: number
  errorIdxs?: Set<number>
  buzzIdxs?: Set<number>
  onSelectIdx?: (idx: number) => void
  /** Rolling beat position during metronome play-along. */
  playheadBeat?: number | null
  /** Active looped bar index (0-based), or null for full exercise. */
  loopBarIdx?: number | null
  onToggleLoopBar?: (barIdx: number) => void
  /** Optional strumming rhythm events (renders arrow strip instead of fret staff). */
  strumEvents?: StrumBeat[]
  strumActiveIdx?: number
  strumErrorIdxs?: Set<number>
}

const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'] as const

function formatBeatLabel(beatInBar: number): string {
  const whole = Math.floor(beatInBar) + 1
  const frac = beatInBar - Math.floor(beatInBar)
  return Math.abs(frac - 0.5) < 0.05 ? '&' : `${whole}`
}

export default function TabStaff({
  notes,
  activeIdx,
  errorIdxs,
  buzzIdxs,
  onSelectIdx,
  playheadBeat = null,
  loopBarIdx = null,
  onToggleLoopBar,
  strumEvents,
  strumActiveIdx = 0,
  strumErrorIdxs,
}: TabStaffProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const noteRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map())

  useEffect(() => {
    const targetIdx = strumEvents ? strumActiveIdx : activeIdx
    const el = noteRefs.current.get(targetIdx)
    const box = scrollRef.current
    if (!el || !box) return
    const targetLeft = el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2
    box.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' })
  }, [activeIdx, strumActiveIdx, strumEvents])

  if (strumEvents && strumEvents.length > 0) {
    const colW = 62
    const totalW = Math.max(420, strumEvents.length * colW + 52)
    const barStarts = new Set<number>()
    const barRanges: Array<{ barIdx: number; startIdx: number; count: number }> = []
    strumEvents.forEach((ev, i) => {
      if (i > 0 && ev.barIdx !== strumEvents[i - 1].barIdx) barStarts.add(i)
      const last = barRanges[barRanges.length - 1]
      if (!last || last.barIdx !== ev.barIdx) {
        barRanges.push({ barIdx: ev.barIdx, startIdx: i, count: 1 })
      } else {
        last.count++
      }
    })

    let playheadX: number | null = null
    if (playheadBeat !== null && strumEvents.length > 0) {
      const firstB = strumEvents[0].beat
      const lastB = strumEvents[strumEvents.length - 1].beat
      if (playheadBeat <= firstB) {
        playheadX = 32
      } else if (playheadBeat >= lastB) {
        playheadX = 32 + (strumEvents.length - 1) * colW
      } else {
        for (let i = 0; i < strumEvents.length - 1; i++) {
          const b0 = strumEvents[i].beat
          const b1 = strumEvents[i + 1].beat
          if (playheadBeat >= b0 && playheadBeat <= b1) {
            const frac = b1 > b0 ? (playheadBeat - b0) / (b1 - b0) : 0
            playheadX = 32 + (i + frac) * colW
            break
          }
        }
      }
    }

    return (
      <div ref={scrollRef} className="relative overflow-x-auto [scrollbar-width:thin]">
        <div className="relative h-32" style={{ width: totalW }}>
          {/* Alternating bar shading */}
          {barRanges.map((br) =>
            br.barIdx % 2 === 1 ? (
              <span
                key={`bg-${br.barIdx}`}
                className="pointer-events-none absolute bottom-1 top-6 rounded-lg"
                style={{
                  left: 32 + br.startIdx * colW - colW / 2,
                  width: br.count * colW,
                  backgroundColor: 'var(--bar-alt)',
                }}
              />
            ) : null,
          )}

          {playheadX !== null && (
            <span
              className="pointer-events-none absolute bottom-1 top-1 z-20 w-0.5 rounded-full bg-[rgb(var(--acc))] shadow-[0_0_8px_rgb(var(--acc)/0.6)]"
              style={{ left: playheadX }}
            />
          )}

          {strumEvents.map((ev, i) => {
            const x = 32 + i * colW
            const showBar = i === 0 || barStarts.has(i)
            const isActive = i === strumActiveIdx
            const isDone = i < strumActiveIdx
            const isError = strumErrorIdxs?.has(i) ?? false
            const dimmed = loopBarIdx !== null && ev.barIdx !== loopBarIdx
            const beatInBar = ev.beat - ev.barIdx * 4
            return (
              <div key={i} className={dimmed ? 'opacity-30' : ''}>
                {i > 0 && barStarts.has(i) && (
                  <span
                    className="absolute bottom-3 top-7 w-px bg-[var(--border2)]"
                    style={{ left: x - colW / 2 }}
                  />
                )}
                {showBar && (
                  <button
                    type="button"
                    onClick={() => onToggleLoopBar?.(ev.barIdx)}
                    className={`absolute top-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      loopBarIdx === ev.barIdx
                        ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white'
                        : 'border-transparent text-[rgb(var(--acc))] hover:border-[rgb(var(--acc)/0.4)] hover:bg-[rgb(var(--acc)/0.1)]'
                    }`}
                    style={{ left: x - 18 }}
                    title="点击单独循环该小节"
                  >
                    {ev.chordName} · #{ev.barIdx + 1}
                  </button>
                )}
                <button
                  ref={(el) => {
                    noteRefs.current.set(i, el)
                  }}
                  type="button"
                  onClick={() => onSelectIdx?.(i)}
                  className={`absolute top-14 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl border text-xl font-bold transition-transform ${
                    isActive
                      ? 'z-10 scale-110 border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white shadow-md'
                      : isError
                        ? 'border-red-500 bg-red-500/90 text-white'
                        : isDone
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : ev.accent
                            ? 'border-[var(--border2)] bg-[var(--panel)] text-[var(--text)] shadow-xs'
                            : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)]'
                  }`}
                  style={{ left: x }}
                >
                  {ev.dir === 'D' ? '↓' : '↑'}
                </button>
                <span
                  className={`absolute bottom-1.5 -translate-x-1/2 text-xs tabular-nums ${
                    ev.accent ? 'font-bold text-[var(--text)]' : 'text-[var(--faint)]'
                  }`}
                  style={{ left: x }}
                >
                  {formatBeatLabel(beatInBar)}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const colW = 46
  const rowGap = 19
  const topPad = 30
  const stringTop = (row: number) => topPad + row * rowGap
  const staffHeight = topPad + 5 * rowGap + 28

  const barStarts = new Set<number>()
  const barRanges: Array<{ barIdx: number; startIdx: number; count: number }> = []
  notes.forEach((n, i) => {
    const b = n.barIdx ?? Math.floor(i / 4)
    const prevB = i > 0 ? (notes[i - 1].barIdx ?? Math.floor((i - 1) / 4)) : -1
    if (i > 0 && b !== prevB) barStarts.add(i)
    const last = barRanges[barRanges.length - 1]
    if (!last || last.barIdx !== b) {
      barRanges.push({ barIdx: b, startIdx: i, count: 1 })
    } else {
      last.count++
    }
  })

  const totalW = Math.max(400, notes.length * colW + 48)

  let playheadX: number | null = null
  if (playheadBeat !== null && notes.length > 0) {
    const firstB = beatOf(notes[0], 0)
    const lastB = beatOf(notes[notes.length - 1], notes.length - 1)
    if (playheadBeat <= firstB) {
      playheadX = 24
    } else if (playheadBeat >= lastB) {
      playheadX = 24 + (notes.length - 1) * colW
    } else {
      for (let i = 0; i < notes.length - 1; i++) {
        const b0 = beatOf(notes[i], i)
        const b1 = beatOf(notes[i + 1], i + 1)
        if (playheadBeat >= b0 && playheadBeat <= b1) {
          const frac = b1 > b0 ? (playheadBeat - b0) / (b1 - b0) : 0
          playheadX = 24 + (i + frac) * colW
          break
        }
      }
    }
  }

  return (
    <div className="flex items-stretch">
      {/* Fixed left string labels */}
      <div
        className="relative w-8 shrink-0 border-r border-[var(--border)] bg-[var(--panel)]"
        style={{ height: staffHeight }}
        aria-hidden
      >
        {STRING_NAMES.map((s, row) => (
          <span
            key={row}
            className="absolute right-2.5 -translate-y-1/2 text-xs font-semibold text-[var(--faint)]"
            style={{ top: stringTop(row) }}
          >
            {s}
          </span>
        ))}
      </div>

      {/* Scrollable TAB timeline */}
      <div
        ref={scrollRef}
        className="relative flex-1 overflow-x-auto [scrollbar-width:thin]"
        style={{ height: staffHeight }}
      >
        <div className="relative h-full" style={{ width: totalW }}>
          {/* Alternating bar shading */}
          {barRanges.map((br) =>
            br.barIdx % 2 === 1 ? (
              <span
                key={`bg-${br.barIdx}`}
                className="pointer-events-none absolute rounded"
                style={{
                  left: 24 + br.startIdx * colW - colW / 2,
                  top: stringTop(0) - 4,
                  width: br.count * colW,
                  height: 5 * rowGap + 8,
                  backgroundColor: 'var(--bar-alt)',
                }}
              />
            ) : null,
          )}

          {/* Horizontal string lines */}
          {Array.from({ length: 6 }, (_, row) => (
            <span
              key={row}
              className="absolute left-0 right-0 h-px bg-[var(--track)]"
              style={{ top: stringTop(row) }}
            />
          ))}

          {/* Rolling playhead */}
          {playheadX !== null && (
            <span
              className="pointer-events-none absolute bottom-2 top-3 z-20 w-0.5 rounded-full bg-[rgb(var(--acc))] shadow-[0_0_8px_rgb(var(--acc)/0.6)]"
              style={{ left: playheadX }}
            />
          )}

          {/* Barlines & clickable bar/chord headers */}
          {notes.map((n, i) => {
            const x = 24 + i * colW
            const b = n.barIdx ?? Math.floor(i / 4)
            const showBarStart = i === 0 || barStarts.has(i)
            const showChord =
              n.chordName && (i === 0 || n.chordName !== notes[i - 1].chordName || barStarts.has(i))
            return (
              <div key={`bar-${i}`}>
                {barStarts.has(i) && (
                  <span
                    className="absolute w-px bg-[var(--border2)]"
                    style={{ left: x - colW / 2, top: stringTop(0), height: 5 * rowGap }}
                  />
                )}
                {(showBarStart || showChord) && (
                  <button
                    type="button"
                    onClick={() => onToggleLoopBar?.(b)}
                    className={`absolute top-0.5 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold transition-colors ${
                      loopBarIdx === b
                        ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white'
                        : 'border-transparent text-[rgb(var(--acc))] hover:border-[rgb(var(--acc)/0.4)] hover:bg-[rgb(var(--acc)/0.1)]'
                    }`}
                    style={{ left: x - 12 }}
                    title={`点击单独循环第 ${b + 1} 小节`}
                  >
                    {n.chordName ? `${n.chordName} · ` : ''}第{b + 1}小节
                  </button>
                )}
              </div>
            )
          })}

          {/* Note fret badges */}
          {notes.map((note, i) => {
            const x = 24 + i * colW
            const row = 5 - note.stringIdx
            const isActive = i === activeIdx
            const isDone = i < activeIdx
            const isError = strumErrorIdxs ? false : (errorIdxs?.has(i) ?? false)
            const isBuzz = !isError && (buzzIdxs?.has(i) ?? false)
            const b = note.barIdx ?? Math.floor(i / 4)
            const dimmed = loopBarIdx !== null && b !== loopBarIdx
            return (
              <button
                key={i}
                ref={(el) => {
                  noteRefs.current.set(i, el)
                }}
                type="button"
                onClick={() => onSelectIdx?.(i)}
                className={`absolute flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border px-1 text-xs font-bold tabular-nums transition-transform ${
                  dimmed ? 'opacity-30' : ''
                } ${
                  isActive
                    ? 'z-10 scale-110 border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white shadow-sm'
                    : isError
                      ? 'border-red-500 bg-red-500/90 text-white'
                      : isBuzz
                        ? 'border-amber-500 bg-amber-500/85 text-white'
                        : isDone
                          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:bg-[var(--sunken)]'
                }`}
                style={{ left: x, top: stringTop(row) }}
                title={`第${i + 1}音：${6 - note.stringIdx}弦${note.fret}品${note.finger ? ` (${note.finger})` : ''}${isBuzz ? ' (杂音)' : ''}`}
              >
                {note.fret}
              </button>
            )
          })}

          {/* Right-hand finger row along bottom */}
          {notes.map((note, i) =>
            note.finger ? (
              <span
                key={`f-${i}`}
                className={`absolute -translate-x-1/2 text-[11px] ${
                  i === activeIdx ? 'font-bold text-[rgb(var(--acc))]' : 'text-[var(--faint)]'
                }`}
                style={{ left: 24 + i * colW, top: stringTop(5) + 12 }}
              >
                {note.finger}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </div>
  )
}
