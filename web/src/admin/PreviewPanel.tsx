import { useCallback } from 'react'
import { LocalStage } from '../LocalApp'
import { prepareMaze } from '../render/prepare'
import { api, type AdminMaze } from './api'

interface Props {
  maze: AdminMaze
  onClose: () => void
  onRename: (title: string) => Promise<void>
  onSetPublished: (published: boolean) => Promise<void>
}

/** One maze, played on this device's own clock, in any style and scheme —
 * a draft looks here exactly as it would on air. */
export function PreviewPanel({ maze, onClose, onRename, onSetPublished }: Props) {
  // Drafts are not on the public route; the admin one serves any maze.
  const load = useCallback((id: string) => api.record(id).then(prepareMaze), [])

  return (
    <div className="preview">
      <LocalStage key={maze.id} mazes={[maze]} pin={maze} load={load} bar />
      <header className="preview-bar">
        <button type="button" onClick={onClose}>
          ‹ Mazes
        </button>
        <button
          type="button"
          className="preview-title"
          aria-label={`Rename ${maze.title}`}
          onClick={() => {
            const title = window.prompt('Name this maze', maze.title)?.trim()
            if (title && title !== maze.title) void onRename(title)
          }}
        >
          {maze.title} <span aria-hidden="true">✎</span> · {maze.status}
        </button>
        <button type="button" className={maze.status === 'draft' ? 'primary' : ''} onClick={() => void onSetPublished(maze.status === 'draft')}>
          {maze.status === 'draft' ? 'Publish' : 'Unpublish'}
        </button>
      </header>
    </div>
  )
}
