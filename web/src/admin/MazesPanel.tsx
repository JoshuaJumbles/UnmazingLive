import { useRef, useState } from 'react'
import { api, NameTaken, Unauthorized, type AdminMaze } from './api'

interface Props {
  mazes: AdminMaze[] | null
  attempt: <T>(action: () => Promise<T>) => Promise<T | undefined>
  refresh: () => Promise<void>
  onPreview: (id: string) => void
}

/** What happened to one file the user chose. */
interface Outcome {
  key: number
  name: string
  state: 'sending' | 'added' | 'replaced' | 'taken' | 'refused'
  detail?: string
  file: File
}

const minutes = (maze: AdminMaze) => {
  // Three dots, eight seconds apart, at fourteen tube-widths a second.
  const seconds = Math.round(maze.length / (14 * maze.tubeWidth) + 16)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function MazesPanel({ mazes, attempt, refresh, onPreview }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const nextKey = useRef(0)

  const update = (key: number, change: Partial<Outcome>) =>
    setOutcomes((all) => all.map((outcome) => (outcome.key === key ? { ...outcome, ...change } : outcome)))

  async function send(outcome: Outcome, replace: boolean) {
    update(outcome.key, { state: 'sending', detail: undefined })
    try {
      const maze = await api.upload(outcome.file, replace)
      update(outcome.key, { state: replace ? 'replaced' : 'added', detail: maze.title })
      await refresh()
    } catch (error) {
      if (error instanceof Unauthorized) return void attempt(() => Promise.reject(error))
      const detail = error instanceof Error ? error.message : 'Something went wrong.'
      update(outcome.key, { state: error instanceof NameTaken ? 'taken' : 'refused', detail })
    }
  }

  function choose(files: FileList | null) {
    const chosen = [...(files ?? [])].map((file) => ({
      key: nextKey.current++,
      name: file.name,
      state: 'sending' as const,
      file,
    }))
    setOutcomes((all) => [...chosen, ...all])
    void sendAll(chosen, false)
  }

  /** One at a time, so a batch from the phone cannot swamp the server. */
  async function sendAll(batch: Outcome[], replace: boolean) {
    for (const outcome of batch) await send(outcome, replace)
  }

  const taken = outcomes.filter(({ state }) => state === 'taken')

  const drafts = mazes?.filter((maze) => maze.status === 'draft') ?? []
  const published = mazes?.filter((maze) => maze.status === 'published') ?? []

  const row = (maze: AdminMaze) => (
    <li key={maze.id} className="maze-row">
      <button type="button" className="maze-name" onClick={() => onPreview(maze.id)}>
        <strong>{maze.title}</strong>
        <span>
          {maze.loopCount > 1 ? `${maze.loopCount} loops` : maze.closed ? 'loop' : 'path'} · {minutes(maze)} walk
        </span>
      </button>
      {maze.status === 'draft' ? (
        <>
          <button
            type="button"
            className="primary"
            onClick={async () => {
              if (await attempt(() => api.setPublished(maze.id, true))) await refresh()
            }}
          >
            Publish
          </button>
          <button
            type="button"
            className="danger"
            onClick={async () => {
              if (!window.confirm(`Delete ${maze.title}? This cannot be undone.`)) return
              await attempt(() => api.remove(maze.id))
              await refresh()
            }}
          >
            Delete
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={async () => {
            if (await attempt(() => api.setPublished(maze.id, false))) await refresh()
          }}
        >
          Unpublish
        </button>
      )}
    </li>
  )

  return (
    <main className="admin-main">
      <input
        ref={picker}
        type="file"
        accept=".svg,image/svg+xml"
        multiple
        hidden
        onChange={(event) => {
          choose(event.target.files)
          event.target.value = ''
        }}
      />
      <button type="button" className="primary upload" onClick={() => picker.current?.click()}>
        Add mazes
      </button>
      <p className="hint">TubeTiles SVG exports. They arrive as drafts.</p>

      {taken.length > 1 && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`Replace ${taken.length} mazes with the files you chose?`)) void sendAll(taken, true)
          }}
        >
          Replace all {taken.length}
        </button>
      )}
      {outcomes.length > 0 && (
        <ul className="outcomes">
          {outcomes.map((outcome) => (
            <li key={outcome.key} className={`outcome outcome-${outcome.state}`}>
              <span className="outcome-name">{outcome.name}</span>
              <span className="outcome-state">
                {outcome.state === 'sending' && 'Sending…'}
                {outcome.state === 'added' && `Added as a draft: ${outcome.detail}`}
                {outcome.state === 'replaced' && 'Replaced'}
                {(outcome.state === 'taken' || outcome.state === 'refused') && outcome.detail}
              </span>
              {outcome.state === 'taken' && (
                <button type="button" onClick={() => void send(outcome, true)}>
                  Replace it
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {mazes === null ? (
        <p className="hint">Loading…</p>
      ) : (
        <>
          <h2>Drafts ({drafts.length})</h2>
          {drafts.length === 0 ? <p className="hint">Nothing waiting.</p> : <ul className="maze-list">{drafts.map(row)}</ul>}
          <h2>Published ({published.length})</h2>
          {published.length === 0 ? (
            <p className="hint">Nothing is on air.</p>
          ) : (
            <ul className="maze-list">{published.map(row)}</ul>
          )}
        </>
      )}
    </main>
  )
}
