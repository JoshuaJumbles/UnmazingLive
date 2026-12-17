import { useCallback, useEffect, useRef, useState } from 'react'
import { animationFor, DEFAULT_SCHEME_ID, DEFAULT_STYLE_ID, type ColorScheme, type MazeSummary } from '@unmazing-live/shared'
import { DebugBar, type DebugState } from './components/DebugBar'
import { MazeStage, type Frame } from './components/MazeStage'
import { loadCatalog, loadMaze } from './lib/loadMaze'
import { look } from './lib/look'
import { LocalPlayer } from './lib/localPlayer'
import { schemeById } from './lib/schemes'
import type { PreparedMaze } from './render/prepare'
import { phaseDurationMs, sceneAt } from './render/scene'
import { styleFor } from './render/styles'

// Local playback (?local): the sequence driven by this tab's own clock. The
// worker is only asked which mazes exist, never what time it is. ?debug
// shows the transport bar. ?maze=maze-73 pins one maze.
// ?t=90 starts paused 90 seconds into the sequence (handy for screenshots).
const params = new URLSearchParams(window.location.search)
const DEBUG = params.has('debug')
const START_AT_S = params.has('t') ? Number(params.get('t')) : null

function createPlayer(mazes: MazeSummary[], pinned: MazeSummary | null): LocalPlayer {
  const player = new LocalPlayer(mazes, pinned)
  if (START_AT_S !== null && Number.isFinite(START_AT_S)) {
    player.timeMs = Math.min(START_AT_S * 1000, player.totalMs - 1)
    player.playing = false
  }
  return player
}

function snapshot(player: LocalPlayer, pinned: boolean): DebugState {
  return {
    mazeId: player.maze.id,
    pinned,
    phase: player.position.phase,
    timeMs: player.timeMs,
    totalMs: player.totalMs,
    playing: player.playing,
    rate: player.rate,
  }
}

export default function LocalApp() {
  const [mazes, setMazes] = useState<MazeSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    loadCatalog().then(setMazes, () => setFailed(true))
  }, [])

  if (failed) return <div className="notice">Could not reach the maze list.</div>
  if (!mazes) return null
  if (mazes.length === 0) return <div className="notice">No mazes are published.</div>
  return <LocalStage mazes={mazes} />
}

interface LocalStageProps {
  mazes: MazeSummary[]
  /** Where a maze's record comes from; the public route unless told otherwise. */
  load?: (id: string) => Promise<PreparedMaze>
  /** Play only this maze, whatever the URL says. */
  pin?: MazeSummary
  /** Show the transport bar even without ?debug. */
  bar?: boolean
  /** Draw in exactly this scheme, whatever is picked: for trying out one
   * that is not saved yet. */
  scheme?: ColorScheme
  /** How many times faster than life to start playing. */
  rate?: number
}

/** A stage that plays `mazes` from this tab's own clock. */
export function LocalStage({ mazes, load = loadMaze, pin, bar = DEBUG, scheme: fixedScheme, rate }: LocalStageProps) {
  const pinnedAtStart = pin ?? mazes.find((maze) => maze.id === params.get('maze')) ?? null
  const playerRef = useRef<LocalPlayer>(null)
  if (!playerRef.current) {
    playerRef.current = createPlayer(mazes, pinnedAtStart)
    if (rate) playerRef.current.rate = rate
  }
  const player = playerRef.current
  const fixedSchemeRef = useRef(fixedScheme)
  fixedSchemeRef.current = fixedScheme

  const loaded = useRef<PreparedMaze | null>(null)
  const pinnedRef = useRef(pinnedAtStart !== null)
  const [mazeId, setMazeId] = useState(player.maze.id)
  const [debug, setDebug] = useState(() => snapshot(player, pinnedRef.current))

  useEffect(() => {
    let cancelled = false
    load(mazeId).then(
      (maze) => {
        if (!cancelled) loaded.current = maze
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [mazeId, load])

  const sync = useCallback(() => {
    setMazeId(player.maze.id)
    setDebug(snapshot(player, pinnedRef.current))
  }, [player])

  // Keep the debug readout moving without re-rendering every frame.
  useEffect(() => {
    if (!bar) return
    const timer = setInterval(sync, 100)
    return () => clearInterval(timer)
  }, [sync, bar])

  const frame = useCallback(
    (deltaMs: number): Frame | null => {
      if (player.tick(deltaMs)) setMazeId(player.maze.id)
      const maze = loaded.current
      // Between mazes the next one may still be loading; draw nothing until it is.
      if (!maze || maze.maze.id !== player.maze.id) return null
      const { phase, elapsedMs } = player.position
      const scheme = fixedSchemeRef.current ?? schemeById(look.scheme ?? DEFAULT_SCHEME_ID)
      const style = styleFor(look.style ?? DEFAULT_STYLE_ID)
      const { walk } = player
      return {
        maze,
        scheme,
        style,
        animationId: animationFor(look.animation).id,
        ...sceneAt(maze.maze, phase, elapsedMs, phaseDurationMs(maze.maze, phase, walk), walk),
      }
    },
    [player],
  )

  return (
    <>
      <MazeStage frame={frame} />
      {bar && (
        <DebugBar
          mazes={mazes}
          state={debug}
          onPin={(id) => {
            pinnedRef.current = id !== null
            player.pin(mazes.find((maze) => maze.id === id) ?? null)
            sync()
          }}
          onTogglePlay={() => {
            player.playing = !player.playing
            sync()
          }}
          onSeek={(timeMs) => {
            player.timeMs = Math.min(timeMs, player.totalMs - 1)
            sync()
          }}
          onRate={(rate) => {
            player.rate = rate
            sync()
          }}
        />
      )}
    </>
  )
}
