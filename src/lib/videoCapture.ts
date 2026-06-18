export interface VideoCaptureController {
  stop: () => void
}

interface TrackProcessor {
  readable: ReadableStream<VideoFrame>
}

type TrackProcessorCtor = new (init: { track: MediaStreamTrack }) => TrackProcessor

export function startTrackVideoCapture(options: {
  track: MediaStreamTrack
  maxWidth: number
  targetFps: number
  jpegQuality: number
  shouldContinue: () => boolean
  onReady: (width: number, height: number) => void
  onFrame: (timestampMs: number, jpeg: ArrayBuffer) => void
  nowMs: () => number
}): VideoCaptureController {
  const {
    track,
    maxWidth,
    targetFps,
    jpegQuality,
    shouldContinue,
    onReady,
    onFrame,
    nowMs,
  } = options

  const frameMs = 1000 / targetFps
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })!

  let stopped = false
  let ready = false
  let outW = 0
  let outH = 0
  let lastFrameAt = 0
  let encoding = false
  let reader: ReadableStreamDefaultReader<VideoFrame> | null = null

  const stop = () => {
    stopped = true
    void reader?.cancel().catch(() => {})
    reader = null
  }

  const handleSource = (
    source: CanvasImageSource,
    sourceWidth: number,
    sourceHeight: number,
    release: () => void,
  ) => {
    try {
      if (!shouldContinue() || stopped) return

      if (!ready) {
        const scale = Math.min(1, maxWidth / sourceWidth)
        outW = Math.round(sourceWidth * scale)
        outH = Math.round(sourceHeight * scale)
        canvas.width = outW
        canvas.height = outH
        onReady(outW, outH)
        ready = true
      }

      const now = performance.now()
      if (encoding || now - lastFrameAt < frameMs) return

      lastFrameAt = now
      encoding = true
      const frameTs = nowMs()

      ctx.drawImage(source, 0, 0, outW, outH)
      canvas.toBlob(
        (blob) => {
          encoding = false
          if (!blob || !shouldContinue() || stopped) return
          void blob.arrayBuffer().then((buf) => onFrame(frameTs, buf))
        },
        'image/jpeg',
        jpegQuality,
      )
    } finally {
      release()
    }
  }

  const Processor = (window as Window & { MediaStreamTrackProcessor?: TrackProcessorCtor })
    .MediaStreamTrackProcessor

  if (Processor) {
    const processor = new Processor({ track })
    reader = processor.readable.getReader()

    void (async () => {
      try {
        while (!stopped && shouldContinue()) {
          const { value: frame, done } = await reader!.read()
          if (done || !frame) break
          handleSource(frame, frame.displayWidth, frame.displayHeight, () => frame.close())
        }
      } catch {
        // cancelado al detener
      } finally {
        try {
          reader?.releaseLock()
        } catch {
          // ya liberado
        }
        reader = null
      }
    })()

    return { stop }
  }

  if (typeof ImageCapture !== 'undefined') {
    const capture = new ImageCapture(track)

    void (async () => {
      try {
        while (!stopped && shouldContinue()) {
          const bitmap = await capture.grabFrame()
          handleSource(bitmap, bitmap.width, bitmap.height, () => bitmap.close())
        }
      } catch {
        // cancelado al detener
      }
    })()

    return { stop }
  }

  const video = document.createElement('video')
  video.srcObject = new MediaStream([track])
  video.muted = true
  video.playsInline = true
  void video.play()

  const timer = window.setInterval(() => {
    if (stopped || !shouldContinue() || video.videoWidth === 0) return
    handleSource(video, video.videoWidth, video.videoHeight, () => {})
  }, frameMs)

  return {
    stop: () => {
      stop()
      window.clearInterval(timer)
      video.pause()
      video.srcObject = null
    },
  }
}
