import { useEffect, useRef } from 'react'
import type { ColorScheme } from '@unmazing-live/shared'
import type { MazePainter } from '../render/drawMaze'
import { painterFor } from '../render/painters'
import type { PreparedMaze } from '../render/prepare'
import type { MazeStyle } from '../render/styles'

export interface Frame {
  maze: PreparedMaze
  scheme: ColorScheme
  style: MazeStyle
  animationId: string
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
    const [under, dotsUnder, over, dotsOver, glow] = stage.querySelectorAll('canvas')
    const layers = { under, dotsUnder, over, dotsOver, glow }
    let raf = 0
    let last = performance.now()
    // One painter per maze and look, replaced when either changes.
    let current: (Pick<Frame, 'maze' | 'scheme' | 'style' | 'animationId'> & { painter: MazePainter }) | null = null

    function loop(now: number) {
      // A backgrounded tab stops firing frames; don't replay the gap as one leap.
      const delta = Math.min(now - last, 250)
      last = now

      const next = frameRef.current(delta)
      if (next) {
        const { maze, scheme, style, animationId } = next
        if (
          current?.maze !== maze ||
          current.scheme !== scheme ||
          current.style !== style ||
          current.animationId !== animationId
        ) {
          const painter = painterFor(animationId, maze, layers, scheme, style)
          current = { maze, scheme, style, animationId, painter }
          // The room changes colour with the maze; CSS eases it across.
          document.body.style.backgroundColor = style.room(scheme)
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
    return () => {
      cancelAnimationFrame(raf)
      // Give the page back the colour it had before any maze was shown.
      document.body.style.backgroundColor = ''
    }
  }, [])

  return (
    <div ref={stageRef} className="stage">
      <canvas />
      <canvas />
      <canvas />
      <canvas />
      <canvas className="glow" />
    </div>
  )
}
