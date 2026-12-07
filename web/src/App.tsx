import LiveApp from './LiveApp'
import LocalApp from './LocalApp'
import { LOCAL } from './lib/config'

export default function App() {
  return LOCAL ? <LocalApp /> : <LiveApp />
}
