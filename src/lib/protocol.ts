export const FRAME_VIDEO = 1
export const FRAME_AUDIO = 2

const HEADER_SIZE = 6
export const PREFERRED_SAMPLE_RATE = 48000
export const AUDIO_BUFFER_SIZE = 2048

export function wsUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws`
}

/** meta = canales de audio (1|2); 0 para video */
export function packFrame(
  type: number,
  timestampMs: number,
  payload: ArrayBuffer,
  meta = 0,
) {
  const packet = new Uint8Array(HEADER_SIZE + payload.byteLength)
  packet[0] = type
  new DataView(packet.buffer).setUint32(1, timestampMs >>> 0, false)
  packet[5] = meta
  packet.set(new Uint8Array(payload), HEADER_SIZE)
  return packet.buffer
}

export function unpackFrame(data: ArrayBuffer) {
  const view = new DataView(data)
  return {
    type: view.getUint8(0),
    timestampMs: view.getUint32(1, false),
    meta: view.getUint8(5),
    payload: data.slice(HEADER_SIZE),
  }
}

export function floatToInt16(sample: number) {
  const clamped = Math.max(-1, Math.min(1, sample))
  return clamped < 0 ? clamped * 32768 : clamped * 32767
}

export function encodePcm16(channels: Float32Array[]) {
  const length = channels[0].length
  const channelCount = channels.length
  const pcm = new Int16Array(length * channelCount)

  if (channelCount === 1) {
    const mono = channels[0]
    for (let i = 0; i < length; i++) {
      pcm[i] = floatToInt16(mono[i])
    }
    return pcm.buffer
  }

  const left = channels[0]
  const right = channels[1]
  for (let i = 0; i < length; i++) {
    pcm[i * 2] = floatToInt16(left[i])
    pcm[i * 2 + 1] = floatToInt16(right[i])
  }
  return pcm.buffer
}

export function decodePcmToBuffer(
  payload: ArrayBuffer,
  channelCount: number,
  sampleRate: number,
  ctx: AudioContext,
) {
  const interleaved = new Int16Array(payload)
  const frameLength = Math.floor(interleaved.length / channelCount)

  if (frameLength === 0) {
    return ctx.createBuffer(1, 1, sampleRate)
  }

  const buffer = ctx.createBuffer(channelCount, frameLength, sampleRate)

  if (channelCount === 1) {
    const channel = buffer.getChannelData(0)
    for (let i = 0; i < frameLength; i++) {
      channel[i] = interleaved[i] / (interleaved[i] < 0 ? 32768 : 32767)
    }
    return buffer
  }

  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  for (let i = 0; i < frameLength; i++) {
    const l = interleaved[i * 2]
    const r = interleaved[i * 2 + 1]
    left[i] = l / (l < 0 ? 32768 : 32767)
    right[i] = r / (r < 0 ? 32768 : 32767)
  }
  return buffer
}

export function viewerPath() {
  return `${window.location.origin}/view`
}

export const SYNC_BUFFER_MS = 280

export function createStreamClock(bufferMs = SYNC_BUFFER_MS) {
  let streamAnchorMs = 0
  let wallAnchorMs = 0
  let anchored = false

  return {
    reset() {
      streamAnchorMs = 0
      wallAnchorMs = 0
      anchored = false
    },
    anchor(firstTimestampMs: number) {
      if (anchored) return
      streamAnchorMs = firstTimestampMs
      wallAnchorMs = performance.now() + bufferMs
      anchored = true
    },
    isAnchored() {
      return anchored
    },
    playheadMs() {
      if (!anchored) return 0
      return streamAnchorMs + Math.max(0, performance.now() - wallAnchorMs)
    },
    streamToAudioTime(ctx: AudioContext, streamTimestampMs: number) {
      return ctx.currentTime + (streamTimestampMs - this.playheadMs()) / 1000
    },
  }
}
