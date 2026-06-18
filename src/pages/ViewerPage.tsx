import { useRef } from 'react'
import { useViewer } from '../hooks/useViewer'

const labels = {
  connecting: 'Conectando...',
  waiting: 'Esperando transmisión...',
  live: 'EN VIVO',
  offline: 'Transmisor desconectado',
  error: 'Error de conexión',
} as const

export function ViewerPage() {
  const { canvasRef, status, error, hasAudio, hasVideo, muted, enableAudio } = useViewer()
  const containerRef = useRef<HTMLDivElement>(null)

  const waiting = !hasVideo

  const handleInteraction = () => {
    if (hasAudio && muted) {
      void enableAudio()
    }
  }

  return (
    <div className="layout viewer-layout">
      <header className="topbar">
        <h1>Stream Viewer</h1>
        <p>Espectador — transmisión remota</p>
      </header>

      <section
        className="stage viewer-stage"
        ref={containerRef}
        onClick={handleInteraction}
        onKeyDown={(e) => e.key === 'Enter' && handleInteraction()}
        role="button"
        tabIndex={0}
      >
        <canvas ref={canvasRef} />

        {waiting && (
          <div className="overlay">
            <p>{labels[status]}</p>
            {error && <p className="error">{error}</p>}
            {status === 'offline' && (
              <p className="hint">El transmisor debe estar activo en localhost.</p>
            )}
          </div>
        )}

        {hasVideo && (
          <>
            <span className="badge">{labels.live}</span>
            {hasAudio && muted && (
              <button
                type="button"
                className="unmute"
                onClick={(e) => {
                  e.stopPropagation()
                  void enableAudio()
                }}
              >
                Pulsa para activar audio
              </button>
            )}
          </>
        )}
      </section>
    </div>
  )
}
