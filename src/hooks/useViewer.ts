import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FRAME_AUDIO,
  FRAME_VIDEO,
  PREFERRED_SAMPLE_RATE,
  createStreamClock,
  decodePcmToBuffer,
  unpackFrame,
  wsUrl,
} from '../lib/protocol'

type Status = 'connecting' | 'waiting' | 'live' | 'offline' | 'error'

interface TimestampedFrame {
  ts: number
  blob: Blob
}

interface PendingAudio {
  ts: number
  payload: ArrayBuffer
}

export function useViewer() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const gainRef = useRef<GainNode | null>(null)
  const sampleRateRef = useRef(PREFERRED_SAMPLE_RATE)
  const channelsRef = useRef(1)
  const clockRef = useRef(createStreamClock())
  const videoQueueRef = useRef<TimestampedFrame[]>([])
  const pendingAudioRef = useRef<PendingAudio[]>([])
  const audioOnRef = useRef(false)
  const renderingRef = useRef(false)
  const liveRef = useRef(false)
  const rafRef = useRef<number | null>(null)
  const shownVideoTsRef = useRef(-1)

  const [status, setStatus] = useState<Status>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [hasAudio, setHasAudio] = useState(false)
  const [hasVideo, setHasVideo] = useState(false)
  const [muted, setMuted] = useState(true)

  const ensureAnchor = useCallback((timestampMs: number) => {
    if (!clockRef.current.isAnchored()) {
      clockRef.current.anchor(timestampMs)
    }
  }, [])

  const scheduleAudio = useCallback(
    (timestampMs: number, payload: ArrayBuffer, channelCount: number) => {
      const ctx = audioCtxRef.current
      const gain = gainRef.current
      if (!ctx || !gain || !audioOnRef.current) return

      const buffer = decodePcmToBuffer(
        payload,
        channelCount,
        sampleRateRef.current,
        ctx,
      )

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(gain)

    let when = clockRef.current.streamToAudioTime(ctx, timestampMs)
    const minWhen = ctx.currentTime + 0.02
    if (when < minWhen) when = minWhen

    source.start(when)
  }, [])

  const flushPendingAudio = useCallback(() => {
    const queue = pendingAudioRef.current
    pendingAudioRef.current = []
    const playhead = clockRef.current.playheadMs()

    for (const chunk of queue) {
      if (chunk.ts >= playhead - 500) {
        scheduleAudio(chunk.ts, chunk.payload, channelsRef.current)
      }
    }
  }, [scheduleAudio])

  const enableAudio = useCallback(async () => {
    const rate = sampleRateRef.current || PREFERRED_SAMPLE_RATE

    if (!audioCtxRef.current) {
      const ctx = new AudioContext({ sampleRate: rate })
      const gain = ctx.createGain()
      gain.gain.value = 1
      gain.connect(ctx.destination)
      audioCtxRef.current = ctx
      gainRef.current = gain
      sampleRateRef.current = ctx.sampleRate
    }

    const ctx = audioCtxRef.current
    if (ctx.state === 'suspended') {
      await ctx.resume()
    }

    audioOnRef.current = true
    setMuted(false)
    flushPendingAudio()
  }, [flushPendingAudio])

  const queueAudio = useCallback(
    (timestampMs: number, payload: ArrayBuffer, packetChannels: number) => {
      ensureAnchor(timestampMs)

      const channels =
        packetChannels === 2 ? 2 : packetChannels === 1 ? 1 : channelsRef.current
      if (packetChannels === 1 || packetChannels === 2) {
        channelsRef.current = channels
      }

      if (!audioOnRef.current) {
        pendingAudioRef.current.push({ ts: timestampMs, payload })
        if (pendingAudioRef.current.length > 60) {
          pendingAudioRef.current.shift()
        }
        return
      }

      scheduleAudio(timestampMs, payload, channels)
    },
    [ensureAnchor, scheduleAudio],
  )

  const queueVideo = useCallback(
    (timestampMs: number, payload: ArrayBuffer) => {
      ensureAnchor(timestampMs)

      const queue = videoQueueRef.current
      queue.push({ ts: timestampMs, blob: new Blob([payload], { type: 'image/jpeg' }) })

      const playhead = clockRef.current.playheadMs()
      while (queue.length > 2 && queue[0].ts < playhead - 800) {
        queue.shift()
      }
      if (queue.length > 24) {
        queue.splice(0, queue.length - 24)
      }
    },
    [ensureAnchor],
  )

  const paintLoop = useCallback(() => {
    rafRef.current = requestAnimationFrame(paintLoop)

    const canvas = canvasRef.current
    const queue = videoQueueRef.current
    if (!canvas || queue.length === 0 || renderingRef.current) return
    if (!clockRef.current.isAnchored()) return

    const playhead = clockRef.current.playheadMs()

    let target: TimestampedFrame | null = null
    for (const frame of queue) {
      if (frame.ts <= playhead) target = frame
      else break
    }

    if (!target || target.ts === shownVideoTsRef.current) return

    shownVideoTsRef.current = target.ts
    renderingRef.current = true

    void createImageBitmap(target.blob)
      .then((bitmap) => {
        const ctx = canvas.getContext('2d', { alpha: false })
        if (!ctx) return

        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width
          canvas.height = bitmap.height
        }

        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()

        if (!liveRef.current) {
          liveRef.current = true
          setHasVideo(true)
          setStatus('live')
        }
      })
      .catch(() => {
        shownVideoTsRef.current = -1
      })
      .finally(() => {
        renderingRef.current = false
      })
  }, [])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(paintLoop)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [paintLoop])

  useEffect(() => {
    const ws = new WebSocket(wsUrl())
    ws.binaryType = 'arraybuffer'

    const reset = () => {
      clockRef.current.reset()
      videoQueueRef.current = []
      pendingAudioRef.current = []
      shownVideoTsRef.current = -1
      audioOnRef.current = false
      liveRef.current = false
      setHasVideo(false)
      setMuted(true)

      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height)
      }
    }

    ws.onopen = () => ws.send(JSON.stringify({ type: 'register-viewer' }))

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        const { type, timestampMs, meta, payload } = unpackFrame(event.data)
        if (type === FRAME_VIDEO) queueVideo(timestampMs, payload)
        if (type === FRAME_AUDIO) queueAudio(timestampMs, payload, meta)
        return
      }

      const msg = JSON.parse(event.data as string)
      switch (msg.type) {
        case 'registered':
        case 'broadcaster-available':
          setStatus('waiting')
          break
        case 'broadcaster-offline':
          reset()
          setStatus('offline')
          break
        case 'stream-start':
          reset()
          if (msg.sampleRate) sampleRateRef.current = msg.sampleRate
          if (msg.channels === 1 || msg.channels === 2) {
            channelsRef.current = msg.channels
          }
          setHasAudio(msg.hasAudio === true)
          setStatus('waiting')
          if (msg.width && msg.height && canvasRef.current) {
            canvasRef.current.width = msg.width
            canvasRef.current.height = msg.height
          }
          break
        case 'stream-stop':
          reset()
          setStatus('waiting')
          break
        default:
          break
      }
    }

    ws.onerror = () => {
      setStatus('error')
      setError('No se pudo conectar')
    }

    return () => {
      reset()
      ws.close()
      void audioCtxRef.current?.close()
      audioCtxRef.current = null
      gainRef.current = null
    }
  }, [queueAudio, queueVideo])

  return { canvasRef, status, error, hasAudio, hasVideo, muted, enableAudio }
}
