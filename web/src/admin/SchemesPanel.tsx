import { schemeProblems, type ColorScheme } from '@unmazing-live/shared'
import type { AdminScheme } from './api'

interface Props {
  schemes: AdminScheme[] | null
  onEdit: (scheme: AdminScheme, isNew: boolean) => void
}

/** A scheme at a glance: the path, then the trail as each dot passes. */
export function Swatches({ scheme }: { scheme: ColorScheme }) {
  return (
    <span className="swatches" style={{ background: scheme.background }} aria-hidden="true">
      {[scheme.path, ...scheme.trail].map((color, i) => (
        <span key={i} style={{ background: color }} />
      ))}
      {scheme.dots.map((color, i) => (
        <span key={`dot-${i}`} className="swatch-dot" style={{ background: color }} />
      ))}
    </span>
  )
}

export function SchemesPanel({ schemes, onEdit }: Props) {
  const row = (scheme: AdminScheme) => (
    <li key={scheme.id} className="maze-row">
      <button type="button" className="maze-name scheme-name" onClick={() => onEdit(scheme, false)}>
        <Swatches scheme={scheme} />
        <span className="scheme-words">
          <strong>{scheme.title}</strong>
          <span>{schemeProblems(scheme).length > 0 ? 'Breaks the brightness rule' : 'Tap to edit'}</span>
        </span>
      </button>
    </li>
  )

  const drafts = schemes?.filter((scheme) => scheme.status === 'draft') ?? []
  const published = schemes?.filter((scheme) => scheme.status === 'published') ?? []
  // A new scheme starts as a copy of one that works, not as a blank.
  const template = published[0] ?? schemes?.[0]

  return (
    <main className="admin-main">
      <button
        type="button"
        className="primary upload"
        disabled={!template}
        onClick={() => template && onEdit({ ...template, id: '', title: '', status: 'draft', createdAt: Date.now() }, true)}
      >
        New scheme
      </button>
      <p className="hint">Starts as a copy of {template?.title ?? 'an existing scheme'}. New schemes are drafts until published.</p>

      {schemes === null ? (
        <p className="hint">Loading…</p>
      ) : (
        <>
          <h2>Drafts ({drafts.length})</h2>
          {drafts.length === 0 ? <p className="hint">Nothing waiting.</p> : <ul className="maze-list">{drafts.map(row)}</ul>}
          <h2>In rotation ({published.length})</h2>
          {published.length === 0 ? (
            <p className="hint">Nothing published: every walk plays in Classic.</p>
          ) : (
            <ul className="maze-list">{published.map(row)}</ul>
          )}
        </>
      )}
    </main>
  )
}
