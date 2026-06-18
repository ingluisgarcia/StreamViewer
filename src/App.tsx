import { BroadcasterPage } from './pages/BroadcasterPage'
import { ViewerPage } from './pages/ViewerPage'

export default function App() {
  return window.location.pathname === '/view' ? <ViewerPage /> : <BroadcasterPage />
}
