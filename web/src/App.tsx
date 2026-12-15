import { lazy, Suspense } from 'react'
import LiveApp from './LiveApp'
import LocalApp from './LocalApp'
import { ADMIN, LOCAL } from './lib/config'

// Loaded only when asked for, so viewers never download the admin tool.
const AdminApp = lazy(() => import('./admin/AdminApp'))

export default function App() {
  if (ADMIN) {
    return (
      <Suspense fallback={null}>
        <AdminApp />
      </Suspense>
    )
  }
  return LOCAL ? <LocalApp /> : <LiveApp />
}
