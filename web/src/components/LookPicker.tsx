import { useState } from 'react'
import { SCHEMES, STYLES } from '@unmazing-live/shared'
import { choose, look } from '../lib/look'

/** Debug controls for this viewer's look. The `auto` ids are what plays
 * when nothing is picked. */
export function LookPicker({ auto }: { auto: { style: string; scheme: string } }) {
  const [picked, setPicked] = useState({ ...look })
  return (
    <>
      {(['style', 'scheme'] as const).map((part) => (
        <select
          key={part}
          title={part === 'style' ? 'Style' : 'Colour scheme'}
          value={picked[part] ?? ''}
          onChange={(e) => {
            choose(part, e.target.value || null)
            setPicked({ ...look })
          }}
        >
          <option value="">Auto ({auto[part]})</option>
          {(part === 'style' ? STYLES : SCHEMES).map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      ))}
    </>
  )
}
