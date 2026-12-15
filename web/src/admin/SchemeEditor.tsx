import { useCallback, useMemo, useState } from 'react'
import { cellColor, cellParts, schemeProblems, STYLES, type ColorScheme } from '@unmazing-live/shared'
import { LocalStage } from '../LocalApp'
import { choose, look } from '../lib/look'
import { prepareMaze } from '../render/prepare'
import { styleFor } from '../render/styles'
import { api, Unauthorized, type AdminMaze, type AdminScheme } from './api'

interface Props {
  initial: AdminScheme
  isNew: boolean
  /** Ids already in use, so a new scheme cannot land on one. */
  taken: string[]
  /** Published mazes, to try the scheme on. */
  mazes: AdminMaze[]
  onClose: () => void
}

/** "Dusk Rose" → "dusk-rose": the same rule the server names mazes by. */
const idFrom = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

const TRAIL_LABELS = ['After 1 dot', 'After 2 dots', 'After 3 dots']
const DOT_LABELS = ['First dot', 'Second dot', 'Third dot']

/**
 * One colour scheme: a colour per role, a maze being walked in it as you
 * change them, and the brightness rule checked as you go.
 */
export function SchemeEditor({ initial, isNew, taken, mazes, onClose }: Props) {
  const [scheme, setScheme] = useState<ColorScheme>(() => {
    const { status: _status, createdAt: _createdAt, ...colours } = initial
    return colours
  })
  const [status, setStatus] = useState(initial.status)
  const [saved, setSaved] = useState(!isNew)
  const [dirty, setDirty] = useState(isNew)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [styleId, setStyleId] = useState(look.style ?? STYLES[0].id)

  const change = (part: Partial<ColorScheme>) => {
    setScheme((current) => ({ ...current, ...part }))
    setDirty(true)
  }
  const changeAt = (role: 'trail' | 'dots', index: number, color: string) => {
    const next = [...scheme[role]] as [string, string, string]
    next[index] = color
    change({ [role]: next })
  }

  const id = saved ? scheme.id : idFrom(scheme.title)
  const problems = useMemo(() => schemeProblems(scheme), [scheme])
  const cell = cellParts(scheme.cell)
  const nameProblem = !scheme.title.trim()
    ? 'Give it a name.'
    : !saved && !id
      ? 'The name needs a letter or a number.'
      : !saved && taken.includes(id)
        ? `There is already a scheme called ${id}.`
        : null

  // The shortest maze shows every stage of the trail soonest.
  const maze = useMemo(() => [...mazes].sort((a, b) => a.length - b.length)[0], [mazes])
  const load = useCallback((mazeId: string) => api.record(mazeId).then(prepareMaze), [])

  /** Runs one admin call, showing what went wrong if it fails. */
  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    setBusy(true)
    try {
      const result = await action()
      setProblem(null)
      return result
    } catch (error) {
      if (error instanceof Unauthorized) onClose()
      else setProblem(error instanceof Error ? error.message : 'Something went wrong.')
      return undefined
    } finally {
      setBusy(false)
    }
  }

  async function save(): Promise<boolean> {
    if (!dirty) return true
    const stored = await run(() => api.saveScheme({ ...scheme, id }))
    if (!stored) return false
    setScheme((current) => ({ ...current, id: stored.id }))
    setStatus(stored.status)
    setSaved(true)
    setDirty(false)
    return true
  }

  async function setPublished(published: boolean) {
    if (!(await save())) return
    const stored = await run(() => api.setSchemePublished(id, published))
    if (stored) setStatus(stored.status)
  }

  const color = (label: string, value: string, onChange: (color: string) => void) => (
    <label className="color-field" key={label}>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
      <span>{label}</span>
      <code>{value}</code>
    </label>
  )

  return (
    <div className="editor">
      <header className="editor-bar">
        <button
          type="button"
          onClick={() => {
            if (dirty && !window.confirm('Leave without saving your changes?')) return
            onClose()
          }}
        >
          ‹ Schemes
        </button>
        <span className="preview-title">
          {scheme.title || 'New scheme'} · {saved ? status : 'not saved'}
        </span>
        <button type="button" className="primary" disabled={busy || !dirty || nameProblem !== null} onClick={() => void save()}>
          {dirty ? 'Save' : 'Saved'}
        </button>
      </header>

      <div className="editor-stage" style={{ background: styleFor(styleId).room(scheme) }}>
        {maze ? (
          <LocalStage key={maze.id} mazes={[maze]} pin={maze} load={load} bar={false} scheme={scheme} rate={4} />
        ) : (
          <p className="hint">Publish a maze to see the scheme on one.</p>
        )}
      </div>

      <main className="editor-fields">
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}

        <label className="text-field">
          <span>Name</span>
          <input
            type="text"
            value={scheme.title}
            maxLength={40}
            placeholder="Dusk Rose"
            onChange={(event) => change({ title: event.target.value })}
          />
        </label>
        {nameProblem && <p className="hint">{nameProblem}</p>}

        <label className="text-field">
          <span>Preview style</span>
          <select
            value={styleId}
            onChange={(event) => {
              choose('style', event.target.value)
              setStyleId(event.target.value)
            }}
          >
            {STYLES.map((style) => (
              <option key={style.id} value={style.id}>
                {style.title}
              </option>
            ))}
          </select>
        </label>

        {problems.length === 0 ? (
          <p className="rule rule-kept">Keeps the brightness rule.</p>
        ) : (
          <ul className="rule rule-broken">
            {problems.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}

        <h2>Trail</h2>
        {color('Unwalked path', scheme.path, (path) => change({ path }))}
        {TRAIL_LABELS.map((label, i) => color(label, scheme.trail[i], (value) => changeAt('trail', i, value)))}

        <h2>Dots</h2>
        {DOT_LABELS.map((label, i) => color(label, scheme.dots[i], (value) => changeAt('dots', i, value)))}

        <h2>Surroundings</h2>
        {color('Background', scheme.background, (background) => change({ background }))}
        {color('Walls', scheme.wall, (wall) => change({ wall }))}
        {color('Tiling', cell.color, (value) => change({ cell: cellColor(value, cell.opacity) }))}
        <label className="text-field">
          <span>Tiling strength</span>
          <input
            type="range"
            min={0}
            max={0.3}
            step={0.005}
            value={cell.opacity}
            onChange={(event) => change({ cell: cellColor(cell.color, Number(event.target.value)) })}
          />
        </label>

        <div className="editor-actions">
          {status === 'draft' ? (
            <button
              type="button"
              className="primary"
              disabled={busy || nameProblem !== null || problems.length > 0}
              onClick={() => void setPublished(true)}
            >
              {dirty ? 'Save and publish' : 'Publish'}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void setPublished(false)}>
              Unpublish
            </button>
          )}
          {saved && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`Delete ${scheme.title}? This cannot be undone.`)) return
                if ((await run(() => api.removeScheme(scheme.id).then(() => true))) === true) onClose()
              }}
            >
              Delete
            </button>
          )}
        </div>
        {status === 'published' && <p className="hint">This scheme is in rotation: saving changes what viewers see.</p>}
      </main>
    </div>
  )
}
