import { useEffect, useRef } from 'react'
import { MazePainter } from '../render/drawMaze'
import type { PreparedMaze } from '../render/prepare'

export interface Frame {
  maze: PreparedMaze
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
    // One painter per maze, replaced when the maze changes.
    let current: { maze: PreparedMaze; painter: MazePainter } | null = null

    function loop(now: number) {
      // A backgrounded tab stops firing frames; don't replay the gap as one leap.
      const delta = Math.min(now - last, 250)
      last = now

      const next = frameRef.current(delta)
      if (next) {
        if (current?.maze !== next.maze) current = { maze: next.maze, painter: new MazePainter(next.maze, layers) }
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
