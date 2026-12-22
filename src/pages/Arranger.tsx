import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'

import ThemeToggle from '@/components/ThemeToggle'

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
  const [error, setError] = useState<string | null>(null)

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
    }
  }, [])

  const togglePlay = () => {
    if (!apiRef.current) return
    if (playing) apiRef.current.pause()
    else apiRef.current.play()
  }

  return (
    <>
      <header className="flex items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800 lg:px-6">
        <p className="text-sm">
          <span className="text-zinc-500">工作台 / </span>
          <span className="font-medium text-zinc-900 dark:text-white">编曲与创作练习</span>
        </p>
        <span className="ml-auto">
          <ThemeToggle />
        </span>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">指弹分解练习 · Am–F–C–G</h2>
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
                alphaTab 渲染的 TAB 谱面，带播放光标与合成吉他音色（含署名标记要求将随谱面一同显示）
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={togglePlay}
                disabled={!apiRef.current && !playing}
                className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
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
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Square className="size-4" aria-hidden />
                停止
              </button>
            </div>
          </div>

          {error && (
            <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">
              谱面加载失败：{error}
            </p>
          )}

          <div
            ref={containerRef}
            className="mt-4 min-h-[320px] w-full overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800"
          />
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
            谱面由 alphaTab（MPL-2.0）通过 alphaTex 示例渲染；后续可接入 Guitar Pro / MusicXML 真实指弹曲谱。
          </p>
        </section>
      </main>
    </>
  )
}
