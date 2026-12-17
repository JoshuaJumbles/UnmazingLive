import { useEffect, useState } from 'react'
import { animationFor, type ChannelPayload } from '@unmazing-live/shared'
import { api, snapshotOf } from './api'

interface Props {
  attempt: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

const CHANNELS = [
  { id: 'main', note: 'What unmazing.live shows.' },
  { id: 'debug', note: 'Every maze in order, about 12× faster.' },
]

/** Where the public site lives, seen from the admin tool. */
const SITE = window.location.hostname.startsWith('admin.')
  ? `${window.location.protocol}//${window.location.hostname.slice('admin.'.length)}`
  : window.location.origin

function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** What each channel is doing right now, with the controls to move it on. */
export function LivePanel({ attempt }: Props) {
  return (
    <main className="admin-main">
      {CHANNELS.map((channel) => (
        <ChannelCard key={channel.id} {...channel} attempt={attempt} />
      ))}
    </main>
  )
}

function ChannelCard({ id, note, attempt }: { id: string; note: string } & Props) {
  const [payload, setPayload] = useState<ChannelPayload | null>(null)
  // The gap between the channel's clock and this device's.
  const [offsetMs, setOffsetMs] = useState(0)
  const [, setTick] = useState(0)

  const accept = (next: ChannelPayload) => {
    setPayload(next)
    setOffsetMs(next.sentAt - Date.now())
  }

  useEffect(() => {
    let stopped = false
    const ask = () =>
      snapshotOf(id).then(
        (next) => !stopped && accept(next),
        () => {},
      )
    void ask()
    const asking = setInterval(ask, 3_000)
    const ticking = setInterval(() => setTick((n) => n + 1), 500)
    return () => {
      stopped = true
      clearInterval(asking)
      clearInterval(ticking)
    }
  }, [id])

  const act = async (action: 'start' | 'stop' | 'skip') => {
    // Everyone watching sees this one happen.
    if (id === 'main' && !window.confirm('Skip ahead on the live channel? Everyone watching will see it.')) return
    const next = await attempt(() => api.channel(id, action))
    if (next) accept(next)
  }

  const playing = payload !== null && payload.phase !== 'standby'

  return (
    <section className="channel-card">
      <h2>{id}</h2>
      <p className="hint">{note}</p>
      {payload === null ? (
        <p className="hint">Loading…</p>
      ) : playing ? (
        <dl>
          <dt>Showing</dt>
          <dd>
            {payload.mazeId} · {payload.styleId} + {animationFor(payload.animationId).id} + {payload.schemeId}
          </dd>
          <dt>Phase</dt>
          <dd>
            {payload.phase} · {clock(payload.phaseEndsAt - (Date.now() + offsetMs))} left
          </dd>
          <dt>Next</dt>
          <dd>{payload.nextMazeId ?? 'standby'}</dd>
          <dt>Walk</dt>
          <dd>{payload.walkNumber}</dd>
        </dl>
      ) : (
        <p>Standing by.</p>
      )}
      <div className="channel-actions">
        <a href={`${SITE}/?debug${id === 'main' ? '' : `&channel=${id}`}`} target="_blank" rel="noreferrer">
          Watch
        </a>
        {!playing && payload && (
          <button type="button" className="primary" onClick={() => void act('start')}>
            Start
          </button>
        )}
        {playing && (
          <button type="button" onClick={() => void act('skip')}>
            Skip phase
          </button>
        )}
        {playing && id !== 'main' && (
          <button type="button" onClick={() => void act('stop')}>
            Stop
          </button>
        )}
      </div>
    </section>
  )
}
