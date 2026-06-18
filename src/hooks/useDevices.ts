import { useCallback, useEffect, useState } from 'react'

export interface DeviceOption {
  deviceId: string
  label: string
}

export function useDevices() {
  const [videoDevices, setVideoDevices] = useState<DeviceOption[]>([])
  const [audioDevices, setAudioDevices] = useState<DeviceOption[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const devices = await navigator.mediaDevices.enumerateDevices()
    setVideoDevices(
      devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Cámara ${i + 1}` })),
    )
    setAudioDevices(
      devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Audio ${i + 1}` })),
    )
  }, [])

  const requestAccess = useCallback(async () => {
    if (!window.isSecureContext) {
      setError('Abre http://localhost:3000 en esta PC para usar la capturadora.')
      return false
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      stream.getTracks().forEach((t) => t.stop())
      await refresh()
      setReady(true)
      setError(null)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permiso denegado')
      return false
    }
  }, [refresh])

  useEffect(() => {
    if (!navigator.mediaDevices) return
    void refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [refresh])

  return { videoDevices, audioDevices, ready, error, requestAccess }
}
