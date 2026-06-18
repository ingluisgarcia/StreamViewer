import { useCallback, useRef, useState } from 'react'

interface CaptureOptions {
  videoDeviceId: string
  audioDeviceId: string
  withAudio: boolean
}

async function openCapture(options: CaptureOptions) {
  const videoStream = await navigator.mediaDevices.getUserMedia({
    video: {
      deviceId: { exact: options.videoDeviceId },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
    audio: false,
  })

  if (!options.withAudio) {
    return videoStream
  }

  const audioConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    sampleRate: { ideal: 48000 },
    channelCount: { ideal: 2 },
    sampleSize: { ideal: 16 },
    ...(options.audioDeviceId
      ? { deviceId: { exact: options.audioDeviceId } }
      : {}),
  }

  try {
    const audioStream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    })
    for (const track of audioStream.getAudioTracks()) {
      videoStream.addTrack(track)
    }
    return videoStream
  } catch {
    const fallback = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: { exact: options.videoDeviceId },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: audioConstraints,
    })
    videoStream.getTracks().forEach((t) => t.stop())
    return fallback
  }
}

export function useLocalCapture() {
  const previewRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [live, setLive] = useState(false)
  const [audioTracks, setAudioTracks] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (previewRef.current) previewRef.current.srcObject = null
    setLive(false)
    setAudioTracks(0)
  }, [])

  const start = useCallback(async (options: CaptureOptions) => {
    stop()
    setError(null)

    try {
      const stream = await openCapture(options)
      streamRef.current = stream
      setAudioTracks(stream.getAudioTracks().length)

      if (previewRef.current) {
        previewRef.current.srcObject = stream
        previewRef.current.muted = false
        await previewRef.current.play()
      }
      setLive(true)
      return stream
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo capturar')
      stop()
      return null
    }
  }, [stop])

  const setMonitorMuted = useCallback((muted: boolean) => {
    if (previewRef.current) previewRef.current.muted = muted
  }, [])

  return { previewRef, live, audioTracks, error, start, stop, setMonitorMuted }
}
