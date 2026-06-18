import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3000
const isProd =
  process.argv.includes('--prod') || process.env.NODE_ENV === 'production'

/** @type {{ ws: import('ws').WebSocket, id: string, streaming?: boolean, hasAudio?: boolean, sampleRate?: number, channels?: number, width?: number, height?: number } | null} */
let broadcaster = null

/** @type {Map<string, import('ws').WebSocket>} */
const viewers = new Map()

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload))
  }
}

function broadcastJson(payload) {
  for (const viewer of viewers.values()) {
    send(viewer, payload)
  }
}

function broadcastBinary(data) {
  for (const viewer of viewers.values()) {
    if (viewer.readyState === viewer.OPEN) {
      viewer.send(data)
    }
  }
}

function streamInfoPayload() {
  return {
    type: 'stream-start',
    mode: 'jpeg',
    hasAudio: broadcaster?.hasAudio ?? false,
    sampleRate: broadcaster?.sampleRate,
    channels: broadcaster?.channels ?? 1,
    width: broadcaster?.width,
    height: broadcaster?.height,
  }
}

function setupWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 * 1024 })

  wss.on('connection', (ws) => {
    const clientId = randomUUID()
    /** @type {'broadcaster' | 'viewer' | null} */
    let role = null

    ws.on('message', (raw, isBinary) => {
      if (isBinary) {
        if (role === 'broadcaster' && broadcaster?.streaming) {
          broadcastBinary(raw)
        }
        return
      }

      let message
      try {
        message = JSON.parse(raw.toString())
      } catch {
        return
      }

      switch (message.type) {
        case 'register-broadcaster': {
          if (broadcaster && broadcaster.ws !== ws) {
            send(ws, { type: 'error', message: 'Ya hay un transmisor activo' })
            return
          }

          role = 'broadcaster'
          broadcaster = { ws, id: clientId, streaming: false }

          send(ws, { type: 'registered', role: 'broadcaster', id: clientId })

          for (const [viewerId, viewerWs] of viewers) {
            send(viewerWs, { type: 'broadcaster-available' })
            if (broadcaster.streaming) {
              send(viewerWs, streamInfoPayload())
            }
            send(ws, { type: 'viewer-joined', viewerId })
          }
          break
        }

        case 'register-viewer': {
          role = 'viewer'
          viewers.set(clientId, ws)
          send(ws, { type: 'registered', role: 'viewer', id: clientId })

          if (broadcaster) {
            send(ws, { type: 'broadcaster-available' })
            if (broadcaster.streaming) {
              send(ws, streamInfoPayload())
            }
            send(broadcaster.ws, { type: 'viewer-joined', viewerId: clientId })
          } else {
            send(ws, { type: 'broadcaster-offline' })
          }
          break
        }

        case 'stream-start': {
          if (role === 'broadcaster' && broadcaster) {
            broadcaster.streaming = true
            broadcaster.hasAudio = message.hasAudio
            broadcaster.sampleRate = message.sampleRate
            broadcaster.channels = message.channels ?? 1
            broadcaster.width = message.width
            broadcaster.height = message.height
            broadcastJson(streamInfoPayload())
          }
          break
        }

        case 'stream-stop': {
          if (role === 'broadcaster' && broadcaster) {
            broadcaster.streaming = false
            broadcaster.hasAudio = false
            broadcaster.sampleRate = undefined
            broadcaster.channels = undefined
            broadcaster.width = undefined
            broadcaster.height = undefined
            broadcastJson({ type: 'stream-stop' })
          }
          break
        }

        default:
          break
      }
    })

    ws.on('close', () => {
      if (role === 'broadcaster' && broadcaster?.ws === ws) {
        broadcaster = null
        broadcastJson({ type: 'broadcaster-offline' })
      }

      if (role === 'viewer') {
        viewers.delete(clientId)
        if (broadcaster) {
          send(broadcaster.ws, { type: 'viewer-left', viewerId: clientId })
        }
      }
    })
  })
}

async function start() {
  /** @type {import('vite').ViteDevServer | null} */
  let vite = null
  const distDir = path.resolve(__dirname, '../dist')

  const server = createServer(async (req, res) => {
    const url = req.url ?? '/'

    if (url === '/api/status') {
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          port: PORT,
          isLive: broadcaster?.streaming === true,
          viewerCount: viewers.size,
        }),
      )
      return
    }

    if (!isProd) {
      vite ??= await (
        await import('vite')
      ).createServer({
        root: path.resolve(__dirname, '..'),
        server: { middlewareMode: true },
      })
      vite.middlewares(req, res, () => {
        res.statusCode = 404
        res.end('Not found')
      })
      return
    }

    const filePath = resolveStaticFile(distDir, url)
    if (!filePath) {
      res.statusCode = 404
      res.end('Not found')
      return
    }

    const ext = path.extname(filePath)
    const types = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
    }

    res.setHeader('Content-Type', types[ext] ?? 'application/octet-stream')
    fs.createReadStream(filePath).pipe(res)
  })

  setupWebSocket(server)

  server.listen(PORT, () => {
    console.log(`Stream Viewer en http://localhost:${PORT}`)
    console.log(`Espectadores: http://TU-TUNNEL-PLAYIT:${PORT}/view`)
    console.log(`Modo: ${isProd ? 'producción' : 'desarrollo'}`)
  })
}

function resolveStaticFile(distDir, url) {
  const safePath = url.split('?')[0]
  let relative = safePath === '/' || safePath === '/view' ? '/index.html' : safePath
  const full = path.normalize(path.join(distDir, relative))

  if (!full.startsWith(distDir)) return null
  if (fs.existsSync(full) && fs.statSync(full).isFile()) return full

  return fs.existsSync(path.join(distDir, 'index.html'))
    ? path.join(distDir, 'index.html')
    : null
}

start().catch((error) => {
  console.error(error)
  process.exit(1)
})
