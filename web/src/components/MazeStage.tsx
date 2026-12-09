import { useEffect, useRef } from 'react'
import type { ColorScheme } from '@unmazing-live/shared'
import { MazePainter } from '../render/drawMaze'
import type { PreparedMaze } from '../render/prepare'

export interface Frame {
  maze: PreparedMaze
  scheme: ColorScheme
  walkers: number[]
  opacity: number
}

/**
 * The stacked canvases, and the only animation loop. Every frame it asks
 * `frame` what to draw — React is not involved per frame, so nothing
 * re-renders at 60Hz. `frame` receives the milliseconds since the previous
 * frame.
 */
export function MazeStage({ frame }: { frame: (deltaMs: number) => Frame | null }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef(frame)
  frameRef.current = frame

  useEffect(() => {
    const stage = stageRef.current!
    const [under, dotsUnder, over, dotsOver] = stage.querySelectorAll('canvas')
    const layers = { under, dotsUnder, over, dotsOver }
    let raf = 0
    let last = performance.now()
    // One painter per maze and scheme, replaced when either changes.
    let current: { maze: PreparedMaze; scheme: ColorScheme; painter: MazePainter } | null = null

    function loop(now: number) {
      // A backgrounded tab stops firing frames; don't replay the gap as one leap.
      const delta = Math.min(now - last, 250)
      last = now

      const next = frameRef.current(delta)
      if (next) {
        if (current?.maze !== next.maze || current.scheme !== next.scheme) {
          current = { maze: next.maze, scheme: next.scheme, painter: new MazePainter(next.maze, layers, next.scheme) }
          // The room changes colour with the maze; CSS eases it across.
          document.body.style.backgroundColor = next.scheme.background
        }
        current.painter.draw(next.walkers, {
          width: stage.clientWidth,
          height: stage.clientHeight,
          dpr: window.devicePixelRatio || 1,
        })
        stage.style.opacity = String(next.opacity)
      } else {
        stage.style.opacity = '0'
      }
      raf = requestAnimationFrame(loop)
    }

    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div ref={stageRef} className="stage">
      <canvas />
      <canvas />
      <canvas />
      <canvas />
    </div>
  )
}
