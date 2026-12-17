import { useState } from 'react'
import { ANIMATIONS, STYLES } from '@unmazing-live/shared'
import { choose, look } from '../lib/look'
import { useSchemes } from '../lib/schemes'

/** Debug controls for this viewer's look. The `auto` ids are what plays
 * when nothing is picked. */
export function LookPicker({ auto }: { auto: { style: string; animation: string; scheme: string } }) {
  const [picked, setPicked] = useState({ ...look })
  const parts = [
    { part: 'style', title: 'Path style', entries: STYLES },
    { part: 'animation', title: 'Animation style', entries: ANIMATIONS },
    { part: 'scheme', title: 'Colour scheme', entries: useSchemes() },
  ] as const
  return (
    <>
      {parts.map(({ part, title, entries }) => (
        <select
          key={part}
          title={title}
          value={picked[part] ?? ''}
          onChange={(e) => {
            choose(part, e.target.value || null)
            setPicked({ ...look })
          }}
        >
          <option value="">Auto ({auto[part]})</option>
          {entries.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      ))}
    </>
  )
}
