import { DEFAULT_ANIMATION_ID, DEFAULT_SCHEME_ID, DEFAULT_STYLE_ID, type MazeSummary, type WalkPhase } from '@unmazing-live/shared'
import { LookPicker } from './LookPicker'

export interface DebugState {
  mazeId: string
  pinned: boolean
  phase: WalkPhase
  timeMs: number
  totalMs: number
  playing: boolean
  rate: number
}

interface Props {
  mazes: MazeSummary[]
  state: DebugState
  onPin: (mazeId: string | null) => void
  onTogglePlay: () => void
  onSeek: (timeMs: number) => void
  onRate: (rate: number) => void
}

function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Local-only transport controls, shown with ?debug. */
export function DebugBar({ mazes, state, onPin, onTogglePlay, onSeek, onRate }: Props) {
  return (
    <div className="debug-bar">
      {/* With one maze there is nothing to pick between. */}
      {mazes.length > 1 && (
        <select value={state.pinned ? state.mazeId : ''} onChange={(e) => onPin(e.target.value || null)}>
          <option value="">Shuffle ({state.mazeId})</option>
          {mazes.map((maze) => (
            <option key={maze.id} value={maze.id}>
              {maze.title}
            </option>
          ))}
        </select>
      )}
      <LookPicker auto={{ style: DEFAULT_STYLE_ID, animation: DEFAULT_ANIMATION_ID, scheme: DEFAULT_SCHEME_ID }} />
      <button type="button" onClick={onTogglePlay}>
        {state.playing ? 'Pause' : 'Play'}
      </button>
      <select value={state.rate} onChange={(e) => onRate(Number(e.target.value))}>
        {[1, 4, 16].map((rate) => (
          <option key={rate} value={rate}>
            {rate}×
          </option>
        ))}
      </select>
      <input
        type="range"
        min={0}
        max={state.totalMs}
        step={50}
        value={state.timeMs}
        onChange={(e) => onSeek(Number(e.target.value))}
      />
      <span className="debug-readout">
        {state.phase} · {clock(state.timeMs)} / {clock(state.totalMs)}
      </span>
    </div>
  )
}
