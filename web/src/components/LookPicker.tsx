import { useState } from 'react'
import { SCHEMES } from '@unmazing-live/shared'
import { chooseScheme, look } from '../lib/look'

/** Debug control for this viewer's look. `autoSchemeId` is what plays when
 * nothing is picked. */
export function LookPicker({ autoSchemeId }: { autoSchemeId: string }) {
  const [schemeId, setSchemeId] = useState(look.schemeId)
  return (
    <select
      title="Colour scheme"
      value={schemeId ?? ''}
      onChange={(e) => {
        chooseScheme(e.target.value || null)
        setSchemeId(look.schemeId)
      }}
    >
      <option value="">Auto ({autoSchemeId})</option>
      {SCHEMES.map((scheme) => (
        <option key={scheme.id} value={scheme.id}>
          {scheme.title}
        </option>
      ))}
    </select>
  )
}
