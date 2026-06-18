import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import {
  AUDIO_BUFFER_SIZE,
  FRAME_AUDIO,
  FRAME_VIDEO,
  encodePcm16,
  packFrame,
  wsUrl,
} from '../lib/protocol'
import { startTrackVideoCapture, type VideoCaptureController } from '../lib/videoCapture'

const MAX_WIDTH = 1280
const TARGET_FPS = 20
const JPEG_QUALITY = 0.62

export function useBroadcast(
  stream: MediaStream | null,
  active: boolean,
  audioContextRef: RefObject<AudioContext | null>,
  withAudio: boolean,
) {
  const wsRef = useRef<WebSocket | null>(null)
  const captureRef = useRef<VideoCaptureController | null>(null)
  const streamStartRef = useRef(0)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const audioChannelsRef = useRef(1)
  const [viewers, setViewers] = useState(0)
  const [sendingAudio, setSendingAudio] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const nowMs = () => Math.round(performance.now() - streamStartRef.current)

  const cleanup = useCallback(() => {
    captureRef.current?.stop()
    captureRef.current = null
    streamStartRef.current = 0
    audioChannelsRef.current = 1
    processorRef.current?.disconnect()
    processorRef.current = null
    setSendingAudio(false)
  }, [])

  const attachAudio = useCallback(
    async (ws: WebSocket, media: MediaStream) => {
      const ctx = audioContextRef.current
      const tracks = media.getAudioTracks()

      if (!withAudio || !ctx || tracks.length === 0) {
        return { sampleRate: 0, channels: 0 }
      }

      if (ctx.state === 'suspended') {
        await ctx.resume()
      }

      const source = ctx.createMediaStreamSource(media)
      const inputChannels = Math.min(2, Math.max(1, source.channelCount || 2))
      audioChannelsRef.current = inputChannels

      const processor = ctx.createScriptProcessor(
        AUDIO_BUFFER_SIZE,
        inputChannels,
        1,
      )
      const mute = ctx.createGain()
      mute.gain.value = 0

      processor.onaudioprocess = (event) => {
        if (ws.readyState !== WebSocket.OPEN) return

        const input = event.inputBuffer
        const n = input.numberOfChannels
        const channels: Float32Array[] = []
        for (let c = 0; c < n; c++) {
          channels.push(input.getChannelData(c))
        }
        if (channels.length === 0) return

        const ch = Math.min(2, channels.length)
        const encoded =
          ch === 1
            ? encodePcm16([channels[0]])
            : encodePcm16([channels[0], channels[1] ?? channels[0]])

        ws.send(packFrame(FRAME_AUDIO, nowMs(), encoded, ch))
      }

      source.connect(processor)
      processor.connect(mute)
      mute.connect(ctx.destination)
      processorRef.current = processor
      setSendingAudio(true)

      return { sampleRate: ctx.sampleRate, channels: inputChannels }
    },
    [audioContextRef, withAudio],
  )

  const begin = useCallback(
    async (ws: WebSocket, media: MediaStream) => {
      cleanup()
      streamStartRef.current = performance.now()

      const audioInfo = await attachAudio(ws, media)
      const hasAudio = audioInfo.sampleRate > 0

      const videoTrack = media.getVideoTracks()[0]
      if (!videoTrack) return

      let streamInfoSent = false

      captureRef.current = startTrackVideoCapture({
        track: videoTrack,
        maxWidth: MAX_WIDTH,
        targetFps: TARGET_FPS,
        jpegQuality: JPEG_QUALITY,
        shouldContinue: () => ws.readyState === WebSocket.OPEN,
        nowMs,
        onReady: (width, height) => {
          if (streamInfoSent) return
          streamInfoSent = true
          ws.send(
            JSON.stringify({
              type: 'stream-start',
              hasAudio,
              sampleRate: hasAudio ? audioInfo.sampleRate : undefined,
              channels: hasAudio ? audioInfo.channels : undefined,
              width,
              height,
            }),
          )
        },
        onFrame: (frameTs, buf) => {
          ws.send(packFrame(FRAME_VIDEO, frameTs, buf))
        },
      })
    },
    [attachAudio, cleanup],
  )

  useEffect(() => {
    if (!active || !stream || (withAudio && !audioContextRef.current)) {
      wsRef.current?.send(JSON.stringify({ type: 'stream-stop' }))
      wsRef.current?.close()
      wsRef.current = null
      cleanup()
      setViewers(0)
      return
    }

    const ws = new WebSocket(wsUrl())
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'register-broadcaster' }))
      void begin(ws, stream)
    }

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return
      const msg = JSON.parse(event.data)
      if (msg.type === 'viewer-joined') setViewers((n) => n + 1)
      if (msg.type === 'viewer-left') setViewers((n) => Math.max(0, n - 1))
      if (msg.type === 'error') setError(msg.message ?? 'Error de transmisión')
    }

    ws.onerror = () => setError('Error de conexión WebSocket')

    return () => {
      ws.send(JSON.stringify({ type: 'stream-stop' }))
      ws.close()
      cleanup()
      setViewers(0)
    }
  }, [active, stream, withAudio, begin, cleanup, audioContextRef])

  return { viewers, sendingAudio, error }
}
