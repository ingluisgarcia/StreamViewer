import { useEffect, useRef, useState } from 'react'
import { useBroadcast } from '../hooks/useBroadcast'
import { useDevices } from '../hooks/useDevices'
import { useLocalCapture } from '../hooks/useLocalCapture'
import { viewerPath } from '../lib/protocol'

function Select({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string
  label: string
  value: string
  options: { deviceId: string; label: string }[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Seleccionar...</option>
        {options.map((o) => (
          <option key={o.deviceId} value={o.deviceId}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function BroadcasterPage() {
  const { videoDevices, audioDevices, ready, error: deviceError, requestAccess } = useDevices()
  const { previewRef, live, audioTracks, error: captureError, start, stop, setMonitorMuted } =
    useLocalCapture()

  const [videoId, setVideoId] = useState('')
  const [audioId, setAudioId] = useState('')
  const [withAudio, setWithAudio] = useState(true)
  const [monitorMuted, setMonitorMutedState] = useState(false)
  const [tunnelUrl, setTunnelUrl] = useState('')
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null)
  const [copied, setCopied] = useState(false)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const { viewers, sendingAudio, error: broadcastError } = useBroadcast(
    activeStream,
    live,
    audioCtxRef,
    withAudio,
  )

  useEffect(() => {
    if (videoDevices[0] && !videoId) setVideoId(videoDevices[0].deviceId)
  }, [videoDevices, videoId])

  useEffect(() => {
    if (audioDevices[0] && !audioId) setAudioId(audioDevices[0].deviceId)
  }, [audioDevices, audioId])

  const shareUrl = tunnelUrl.trim()
    ? `${tunnelUrl.replace(/\/$/, '')}/view`
    : `${viewerPath()} (configura tu túnel playit abajo)`

  const handleStart = async () => {
    if (!ready) {
      const ok = await requestAccess()
      if (!ok) return
    }

    if (withAudio) {
      audioCtxRef.current = new AudioContext()
      await audioCtxRef.current.resume()
    } else {
      audioCtxRef.current = null
    }

    const media = await start({ videoDeviceId: videoId, audioDeviceId: audioId, withAudio })
    if (media) {
      setActiveStream(media)
      setMonitorMuted(monitorMuted)
    }
  }

  const handleStop = () => {
    stop()
    setActiveStream(null)
    void audioCtxRef.current?.close()
    audioCtxRef.current = null
  }

  const toggleMonitor = () => {
    const next = !monitorMuted
    setMonitorMutedState(next)
    setMonitorMuted(next)
  }

  const copyLink = async () => {
    if (!tunnelUrl.trim()) return
    await navigator.clipboard.writeText(shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const error = deviceError || captureError || broadcastError

  return (
    <div className="layout">
      <header className="topbar">
        <h1>Stream Viewer</h1>
        <p>Transmisor — usa localhost, comparte el enlace playit</p>
      </header>

      <div className="grid">
        <section className="stage" ref={containerRef}>
          <video ref={previewRef} autoPlay playsInline />
          {!live && <div className="overlay">Vista previa de la capturadora</div>}
          {live && <span className="badge">EN VIVO · {viewers} espectador(es)</span>}
        </section>

        <aside className="panel">
          {!ready && (
            <div className="notice">
              <p>Concede acceso a la capturadora y al audio.</p>
              <button type="button" onClick={() => void requestAccess()}>
                Conceder permisos
              </button>
            </div>
          )}

          <Select
            id="video"
            label="Capturadora / Cámara"
            value={videoId}
            options={videoDevices}
            onChange={setVideoId}
            disabled={!ready}
          />

          <label className="check">
            <input
              type="checkbox"
              checked={withAudio}
              onChange={(e) => setWithAudio(e.target.checked)}
              disabled={!ready || live}
            />
            Incluir audio
          </label>

          {withAudio && (
            <Select
              id="audio"
              label="Entrada de audio (HDMI / USB)"
              value={audioId}
              options={audioDevices}
              onChange={setAudioId}
              disabled={!ready || live}
            />
          )}

          {live && withAudio && (
            <p className={`audio-status ${audioTracks > 0 && sendingAudio ? 'ok' : 'warn'}`}>
              {audioTracks === 0
                ? 'Sin pista de audio — prueba otra entrada'
                : sendingAudio
                  ? `Audio enviándose (${audioTracks} pista)`
                  : 'Audio capturado, iniciando envío...'}
            </p>
          )}

          <div className="actions">
            {!live ? (
              <button type="button" className="primary" disabled={!videoId} onClick={() => void handleStart()}>
                Iniciar transmisión
              </button>
            ) : (
              <>
                <button type="button" className="secondary" onClick={toggleMonitor}>
                  {monitorMuted ? 'Activar audio local' : 'Silenciar audio local'}
                </button>
                <button type="button" className="danger" onClick={handleStop}>
                  Detener
                </button>
              </>
            )}
          </div>

          <div className="share">
            <h2>Enlace playit para espectadores</h2>
            <p>Pega la URL que te da playit (sin /view). Ej: http://209.x.x.x:1234</p>
            <input
              type="url"
              placeholder="http://tu-tunnel.playit.gg:1234"
              value={tunnelUrl}
              onChange={(e) => setTunnelUrl(e.target.value)}
            />
            <div className="share-row">
              <code>{shareUrl}</code>
              <button type="button" onClick={() => void copyLink()} disabled={!tunnelUrl.trim()}>
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          </div>

          {error && <p className="error">{error}</p>}

          <ul className="tips">
            <li>Tú transmites desde <strong>http://localhost:3000</strong></li>
            <li>El audio HDMI suele ser un dispositivo distinto al video</li>
            <li>En playit, apunta el túnel al puerto <strong>3000</strong></li>
          </ul>
        </aside>
      </div>
    </div>
  )
}
