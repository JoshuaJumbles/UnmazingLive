import { useCallback, useEffect, useState } from 'react'
import './admin.css'
import { api, savedToken, Unauthorized, type AdminMaze } from './api'
import { LivePanel } from './LivePanel'
import { MazesPanel } from './MazesPanel'
import { PreviewPanel } from './PreviewPanel'

type Tab = 'mazes' | 'live'

/**
 * The admin tool: add mazes, look at them, and decide what is on air.
 * Everything it does goes through the admin API with a token entered once
 * on this device.
 */
export default function AdminApp() {
  const [signedIn, setSignedIn] = useState(() => savedToken.get() !== null)
  const [tab, setTab] = useState<Tab>('mazes')
  const [mazes, setMazes] = useState<AdminMaze[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState<string | null>(null)

  const signOut = useCallback(() => {
    savedToken.clear()
    setSignedIn(false)
    setMazes(null)
  }, [])

  /** Runs an admin action, signing out if the token has stopped working. */
  const attempt = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await action()
        setProblem(null)
        return result
      } catch (error) {
        if (error instanceof Unauthorized) signOut()
        else setProblem(error instanceof Error ? error.message : 'Something went wrong.')
        return undefined
      }
    },
    [signOut],
  )

  const refresh = useCallback(async () => {
    const list = await attempt(api.mazes)
    if (list) setMazes(list)
  }, [attempt])

  useEffect(() => {
    if (signedIn) void refresh()
  }, [signedIn, refresh])

  if (!signedIn) return <SignIn onSignedIn={() => setSignedIn(true)} />

  const shown = mazes?.find((maze) => maze.id === previewing)
  if (shown) {
    return (
      <PreviewPanel
        maze={shown}
        onClose={() => setPreviewing(null)}
        onSetPublished={async (published) => {
          if (await attempt(() => api.setPublished(shown.id, published))) await refresh()
        }}
      />
    )
  }

  return (
    <div className="admin">
      <header className="admin-header">
        <h1>Unmazing admin</h1>
        <nav>
          <button type="button" className={tab === 'mazes' ? 'tab tab-on' : 'tab'} onClick={() => setTab('mazes')}>
            Mazes
          </button>
          <button type="button" className={tab === 'live' ? 'tab tab-on' : 'tab'} onClick={() => setTab('live')}>
            Live
          </button>
        </nav>
        <button type="button" className="quiet" onClick={signOut}>
          Sign out
        </button>
      </header>

      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {tab === 'mazes' && (
        <MazesPanel mazes={mazes} attempt={attempt} refresh={refresh} onPreview={(id) => setPreviewing(id)} />
      )}
      {tab === 'live' && <LivePanel attempt={attempt} />}
    </div>
  )
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  return (
    <form
      className="admin sign-in"
      onSubmit={async (event) => {
        event.preventDefault()
        setChecking(true)
        try {
          await api.check(token.trim())
          savedToken.set(token.trim())
          onSignedIn()
        } catch (error) {
          setRefused(error instanceof Unauthorized ? error.message : 'Could not reach the server.')
        } finally {
          setChecking(false)
        }
      }}
    >
      <h1>Unmazing admin</h1>
      <label htmlFor="admin-token">Admin token</label>
      <input
        id="admin-token"
        type="password"
        autoComplete="current-password"
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      {refused && (
        <p className="problem" role="alert">
          {refused}
        </p>
      )}
      <button type="submit" className="primary" disabled={!token.trim() || checking}>
        {checking ? 'Checking…' : 'Sign in'}
      </button>
      <p className="hint">Kept on this device until you sign out.</p>
    </form>
  )
}
