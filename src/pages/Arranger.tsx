import { useEffect, useRef, useState } from 'react'
import { Guitar, Pause, Play, Square } from 'lucide-react'


const ALPHATAB_VERSION = '1.9.0'
const CDN = `https://cdn.jsdelivr.net/npm/@coderline/alphatab@${ALPHATAB_VERSION}/dist`

// alphaTex: fret.string with 1 = high E string, 6 = low E string.
const SCORE_TEX = `
\\title '指弹分解练习 Am-F-C-G'
\\tempo 84
.
\\track "Fingerstyle Guitar"
:4 0.5 0.3 1.2 0.1 | 0.5 0.3 1.2 0.1 | 3.4 2.3 1.2 1.1 | 3.4 2.3 1.2 1.1 |
3.5 0.3 1.2 0.1 | 3.5 0.3 1.2 0.1 | 3.6 0.3 0.2 3.1 | 3.6 0.3 0.2 3.1 |
`

const FOLK_TEX = `
\\title '民谣分解练习 Em-G-D-C'
\\tempo 76
.
\\track "Fingerstyle Guitar"
:4 0.6 2.5 0.4 0.3 | 0.6 2.5 0.4 0.3 | 3.6 2.5 0.4 3.1 | 3.6 2.5 0.4 3.1 |
0.4 2.3 3.2 2.1 | 0.4 2.3 3.2 2.1 | 3.5 2.4 0.3 1.2 | 3.5 2.4 0.3 1.2 |
`

const ARPEGGIO_TEX = `
\\title '经典琶音练习 C-Am-Dm-G'
\\tempo 80
.
\\track "Fingerstyle Guitar"
:4 3.5 0.3 1.2 0.1 | 3.5 0.3 1.2 0.1 | 0.5 2.4 2.3 1.2 | 0.5 2.4 2.3 1.2 |
0.4 2.3 3.2 1.1 | 0.4 2.3 3.2 1.1 | 3.6 0.4 0.3 3.1 | 3.6 0.4 0.3 3.1 |
`

interface DemoScore {
  id: string
  label: string
  title: string
  tempo: number
  tex: string
}

const DEMO_SCORES: DemoScore[] = [
  {
    id: 'fingerstyle',
    label: 'Am–F–C–G 指弹分解练习 (84 BPM)',
    title: '指弹分解练习 · Am–F–C–G',
    tempo: 84,
    tex: SCORE_TEX,
  },
  {
    id: 'folk',
    label: 'Em–G–D–C 民谣分解 (76 BPM)',
    title: '民谣分解 · Em–G–D–C',
    tempo: 76,
    tex: FOLK_TEX,
  },
  {
    id: 'arpeggio',
    label: 'C–Am–Dm–G 经典琶音 (80 BPM)',
    title: '经典琶音 · C–Am–Dm–G',
    tempo: 80,
    tex: ARPEGGIO_TEX,
  },
]

interface AlphaTabApiLike {
  tex: (tex: string) => void
  play: () => void
  pause: () => void
  stop: () => void
  destroy: () => void
  error: { on: (cb: (e: unknown) => void) => void }
  playerStateChanged: { on: (cb: (e: { state: number }) => void) => void }
}

export default function ArrangerPage() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const apiRef = useRef<AlphaTabApiLike | null>(null)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scoreId, setScoreId] = useState(DEMO_SCORES[0].id)
  const activeScore = DEMO_SCORES.find((s) => s.id === scoreId) ?? DEMO_SCORES[0]

  useEffect(() => {
    let destroyed = false
    let api: AlphaTabApiLike | null = null

    void (async () => {
      const at = await import('@coderline/alphatab')
      if (destroyed || !containerRef.current) return
      const created = new at.AlphaTabApi(containerRef.current, {
        core: {
          fontDirectory: `${CDN}/font/`,
          tex: true,
        },
        display: {
          layoutMode: at.LayoutMode.Page,
        },
        player: {
          enablePlayer: true,
          enableCursor: true,
          enableAnimatedBeatCursor: true,
          soundFont: `${CDN}/soundfont/sonivox.sf3`,
        },
      }) as unknown as AlphaTabApiLike
      api = created
      apiRef.current = api
      setReady(true)
      created.error.on((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e)),
      )
      // PlayerState.Playing === 1
      created.playerStateChanged.on((e: { state: number }) => setPlaying(e.state === 1))
      created.tex(SCORE_TEX)
    })().catch((e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    )

    return () => {
      destroyed = true
      api?.destroy()
      apiRef.current = null
      setReady(false)
    }
  }, [])

  const togglePlay = () => {
    if (!apiRef.current) return
    if (playing) apiRef.current.pause()
    else apiRef.current.play()
  }

  const switchScore = (id: string) => {
    setScoreId(id)
    const next = DEMO_SCORES.find((s) => s.id === id)
    if (!next || !apiRef.current) return
    apiRef.current.stop()
    apiRef.current.tex(next.tex)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
          <Guitar className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-[var(--text)] dark:text-white">
            谱面同步练习
          </h1>
          <p className="text-xs text-[var(--faint)]">
            alphaTab 实时光标跟弹 · 合成吉他示范音色
          </p>
        </div>
        <span
          className={`ml-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium tabular-nums ${
            !ready
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300'
              : playing
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)]'
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${
              !ready ? 'animate-pulse bg-amber-500' : playing ? 'animate-pulse bg-emerald-500' : 'bg-zinc-400'
            }`}
            aria-hidden
          />
          {!ready ? '加载音色中...' : playing ? '播放中' : '就绪'}
        </span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 lg:p-4">
        <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3.5">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold leading-tight">{activeScore.title}</h2>
              <p className="mt-0.5 text-xs leading-snug text-[var(--faint)]">
                alphaTab 渲染的 TAB 谱面，带播放光标与合成吉他音色（含署名标记要求将随谱面一同显示）
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                disabled={!ready && !playing}
                className="flex items-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-4 py-1.5 text-sm font-medium text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {playing ? (
                  <Pause className="size-4" aria-hidden />
                ) : (
                  <Play className="size-4" aria-hidden />
                )}
                {playing ? '暂停' : '播放'}
              </button>
              <button
                type="button"
                onClick={() => apiRef.current?.stop()}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--sunken)] dark:hover:bg-[var(--sunken)]"
              >
                <Square className="size-4" aria-hidden />
                停止
              </button>
            </div>
          </div>

          <div
            className="mt-2 flex shrink-0 flex-wrap items-center gap-2"
            role="group"
            aria-label="示范曲谱切换"
          >
            <span className="mr-1 text-xs font-medium text-[var(--faint)]">示范曲谱</span>
            {DEMO_SCORES.map((score) => (
              <button
                key={score.id}
                type="button"
                disabled={!ready}
                aria-pressed={score.id === scoreId}
                onClick={() => switchScore(score.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  score.id === scoreId
                    ? 'bg-[rgb(var(--acc))] text-white shadow-sm'
                    : 'border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]'
                }`}
              >
                {score.label}
              </button>
            ))}
            <span className="ml-auto hidden rounded-full border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1 text-[11px] font-medium tabular-nums text-[var(--muted)] sm:inline-flex">
              {activeScore.tempo} BPM · 4/4 · 标准调弦
            </span>
          </div>

          {error && (
            <p className="mt-2 shrink-0 rounded-lg bg-red-500/10 px-3 py-1.5 text-xs text-red-500">
              谱面加载失败：{error}
            </p>
          )}

          <div
            ref={containerRef}
            className="mt-3 min-h-0 flex-1 w-full overflow-y-auto rounded-xl bg-[#fafaf8] p-4 text-zinc-900 shadow-inner ring-1 ring-black/10 sm:p-5"
          />
          <p className="mt-2 shrink-0 text-xs leading-snug text-[var(--faint)]">
            谱面由 alphaTab（MPL-2.0）通过 alphaTex 示例渲染；后续可接入 Guitar Pro / MusicXML 真实指弹曲谱。
          </p>
        </section>
      </main>
    </div>
  )
}
