import { useCallback, useEffect, useRef, useState } from 'react'
import { animationFor, walkIn, type ChannelPayload } from '@unmazing-live/shared'
import { LookPicker } from './components/LookPicker'
import { MazeStage, type Frame } from './components/MazeStage'
import { ChannelConnection } from './lib/channelConnection'
import { CHANNEL_ID, DEBUG } from './lib/config'
import { loadMaze, peekMaze } from './lib/loadMaze'
import { look } from './lib/look'
import { refreshSchemes, schemeById } from './lib/schemes'
import { sceneAt } from './render/scene'
import { styleFor } from './render/styles'

function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * The live view: whatever the channel is showing, in step with every other
 * viewer. All of the picture comes from the channel's latest snapshot plus
 * the time — this component only decides what surrounds it.
 */
export default function LiveApp() {
  const connectionRef = useRef<ChannelConnection>(null)
  connectionRef.current ??= new ChannelConnection(CHANNEL_ID)
  const connection = connectionRef.current

  const [payload, setPayload] = useState<ChannelPayload | null>(null)
  const [status, setStatus] = useState({ connected: false, missing: false })
  const [, setTick] = useState(0)

  useEffect(() => {
    connection.onChange = () => {
      setPayload(connection.payload)
      setStatus({ connected: connection.connected, missing: connection.missing })
    }
    connection.open()
    return () => connection.close()
  }, [connection])

  // Fetch this maze, and the one after it so the hand-off never waits.
  const mazeId = payload?.mazeId ?? null
  const nextMazeId = payload?.nextMazeId ?? null
  useEffect(() => {
    if (mazeId) void loadMaze(mazeId)
    if (nextMazeId) void loadMaze(nextMazeId)
    // A scheme may have been added or changed since the last maze.
    refreshSchemes()
  }, [mazeId, nextMazeId])

  // Keeps the debug countdown moving.
  useEffect(() => {
    if (!DEBUG) return
    const timer = setInterval(() => setTick((n) => n + 1), 250)
    return () => clearInterval(timer)
  }, [])

  const frame = useCallback((): Frame | null => {
    const current = connection.payload
    if (!current || !current.mazeId || current.phase === 'standby') return null
    const maze = peekMaze(current.mazeId)
    if (!maze) return null
    const duration = current.phaseEndsAt - current.phaseStartedAt
    // Hold at the end of a phase until the channel says what comes next.
    const elapsed = Math.min(duration, Math.max(0, connection.now() - current.phaseStartedAt))
    // The channel's look, unless this viewer has picked their own.
    const scheme = schemeById(look.scheme ?? current.schemeId)
    const style = styleFor(look.style ?? current.styleId)
    const animation = animationFor(look.animation ?? current.animationId)
    const walk = look.animation ? walkIn(animation, current.walk) : current.walk
    return { maze, scheme, style, animationId: animation.id, ...sceneAt(maze.maze, current.phase, elapsed, duration, walk) }
  }, [connection])

  const interruptible = CHANNEL_ID !== 'main'

  return (
    <>
      <MazeStage frame={frame} />

      {status.missing && <div className="notice">There is no channel called “{CHANNEL_ID}”.</div>}

      {payload?.phase === 'standby' && (
        <div className="notice">
          <div className="notice-title">{CHANNEL_ID}</div>
          <div>Standing by.</div>
          <button type="button" onClick={() => void connection.post('start')}>
            Start
          </button>
        </div>
      )}

      {DEBUG && (
        <div className="debug-bar">
          <span className={status.connected ? 'dot dot-on' : 'dot'} title={status.connected ? 'connected' : 'reconnecting'} />
          <span>{CHANNEL_ID}</span>
          {payload ? (
            <span className="debug-readout debug-readout-left">
              {payload.phase}
              {payload.mazeId && ` · ${payload.mazeId}`}
              {payload.mazeId && ` · ${styleFor(payload.styleId).id} + ${animationFor(payload.animationId).id} + ${schemeById(payload.schemeId).id}`}
              {payload.phase !== 'standby' && ` · ${clock(payload.phaseEndsAt - connection.now())} left`}
              {payload.nextMazeId && ` · next ${payload.nextMazeId}`}
              {` · walk ${payload.walkNumber}`}
            </span>
          ) : (
            <span className="debug-readout debug-readout-left">{status.connected ? 'waiting…' : 'connecting…'}</span>
          )}
          <LookPicker
            auto={{
              style: styleFor(payload?.styleId).id,
              animation: animationFor(payload?.animationId).id,
              scheme: schemeById(payload?.schemeId).id,
            }}
          />
          {interruptible && payload && payload.phase !== 'standby' && (
            <>
              <button type="button" onClick={() => void connection.post('skip')}>
                Skip phase
              </button>
              <button type="button" onClick={() => void connection.post('stop')}>
                Stop
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
