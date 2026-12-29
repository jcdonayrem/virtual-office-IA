import {
  AIGatewayError,
  requestGroqChat,
  requestGroqContinuation,
  validateChatPayload,
  validateContinuationPayload,
} from './aiGateway.mjs'
import { verifySupabaseAccessToken } from './supabaseAuth.mjs'

const MAX_BODY_BYTES = 16 * 1024
const MAX_CONTINUATION_BODY_BYTES = 192 * 1024
const BODY_READ_TIMEOUT_MS = 10_000
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 5
const RATE_LIMIT_MAX_CLIENTS = 10_000

function sendJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return

  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function getRequestOrigin(req) {
  const origin = req.headers.origin
  const host = req.headers.host

  if (typeof origin !== 'string' || typeof host !== 'string') return null

  try {
    const parsedOrigin = new URL(origin)

    if (!['http:', 'https:'].includes(parsedOrigin.protocol)) return null
    if (parsedOrigin.origin !== origin) return null
    if (parsedOrigin.host.toLowerCase() !== host.toLowerCase()) return null

    const fetchSite = req.headers['sec-fetch-site']

    if (fetchSite !== undefined) {
      if (fetchSite !== 'same-origin') return null
    } else {
      const referer = req.headers.referer
      if (typeof referer !== 'string') return null

      const parsedReferer = new URL(referer)
      if (parsedReferer.origin !== parsedOrigin.origin) return null
    }

    return parsedOrigin.origin
  } catch {
    return null
  }
}

function getClientAddress(req) {
  const address = req.socket?.remoteAddress
  return typeof address === 'string' && address ? address : 'unknown'
}

function createRateLimiter({
  windowMs = RATE_LIMIT_WINDOW_MS,
  maxRequests = RATE_LIMIT_MAX_REQUESTS,
  maxClients = RATE_LIMIT_MAX_CLIENTS,
  now = Date.now,
} = {}) {
  const clients = new Map()

  return (client) => {
    const currentTime = now()
    let entry = clients.get(client)

    if (!entry || currentTime - entry.startedAt >= windowMs) {
      entry = { startedAt: currentTime, count: 0 }
      clients.delete(client)
      clients.set(client, entry)
    }

    entry.count += 1

    if (clients.size > maxClients) {
      const oldestClient = clients.keys().next().value
      if (oldestClient !== undefined) clients.delete(oldestClient)
    }

    return entry.count <= maxRequests
  }
}

async function readJsonBody(
  req,
  timeoutMs = BODY_READ_TIMEOUT_MS,
  maxBytes = MAX_BODY_BYTES,
) {
  const readPromise = (async () => {
    const contentLength = req.headers['content-length']

    if (contentLength !== undefined) {
      if (!/^\d+$/.test(contentLength) || Number(contentLength) > maxBytes) {
        throw new AIGatewayError(
          'AI_REQUEST_TOO_LARGE',
          'Request body exceeds the allowed limit.',
          413,
        )
      }
    }

    const chunks = []
    let totalBytes = 0

    for await (const chunk of req) {
      totalBytes += chunk.length

      if (totalBytes > maxBytes) {
        throw new AIGatewayError(
          'AI_REQUEST_TOO_LARGE',
          'Request body exceeds the allowed limit.',
          413,
        )
      }

      chunks.push(chunk)
    }

    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      throw new AIGatewayError(
        'AI_INVALID_JSON',
        'Request body must contain valid JSON.',
        400,
      )
    }
  })()

  let timeout
  try {
    return await Promise.race([
      readPromise,
      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          reject(new AIGatewayError(
            'AI_BODY_TIMEOUT',
            'Request body timed out.',
            408,
          ))
        }, timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

export function createAIChatHandler({
  env = process.env,
  fetchImpl = globalThis.fetch,
  rateLimiter = createRateLimiter(),
  bodyTimeoutMs = BODY_READ_TIMEOUT_MS,
  authMode = env.VIRTUAL_OFFICE_MODE || 'local',
  authVerifier = verifySupabaseAccessToken,
} = {}) {
  const normalizedAuthMode =
    typeof authMode === 'string' ? authMode.trim().toLowerCase() : ''

  if (!['local', 'cloud'].includes(normalizedAuthMode)) {
    throw new Error('Invalid AI chat authentication mode.')
  }

  const gatewayEnv = {
    GROQ_API_KEY: env.GROQ_API_KEY,
    GROQ_MODEL: env.GROQ_MODEL,
  }

  return async function handleAIChat(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return sendJson(res, 405, {
        ok: false,
        error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed.' },
      })
    }

    if (!getRequestOrigin(req)) {
      return sendJson(res, 403, {
        ok: false,
        error: { code: 'AI_ORIGIN_REJECTED', message: 'Request origin is not allowed.' },
      })
    }

    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      return sendJson(res, 415, {
        ok: false,
        error: { code: 'AI_CONTENT_TYPE_INVALID', message: 'Content-Type must be application/json.' },
      })
    }

    if (!rateLimiter(getClientAddress(req))) {
      return sendJson(res, 429, {
        ok: false,
        error: { code: 'AI_REQUEST_RATE_LIMITED', message: 'Too many requests. Please try again shortly.' },
      })
    }

    try {
      if (normalizedAuthMode === 'cloud') {
        const authorization = req.headers.authorization

        if (typeof authorization !== 'string' || !authorization.trim()) {
          return sendJson(res, 401, {
            ok: false,
            error: {
              code: 'AUTH_REQUIRED',
              message: 'A valid sign-in session is required.',
            },
          })
        }

        const match = /^Bearer ([^\s]+)$/i.exec(authorization)

        if (!match) {
          return sendJson(res, 401, {
            ok: false,
            error: {
              code: 'AUTH_INVALID',
              message: 'The sign-in session is invalid or expired.',
            },
          })
        }

        let authContext = null

        try {
          authContext = await authVerifier(match[1])
        } catch {
          authContext = null
        }

        if (
          !authContext ||
          typeof authContext.userId !== 'string' ||
          !authContext.userId.trim()
        ) {
          return sendJson(res, 401, {
            ok: false,
            error: {
              code: 'AUTH_INVALID',
              message: 'The sign-in session is invalid or expired.',
            },
          })
        }

        req.authContext = Object.freeze({
          userId: authContext.userId,
        })
      }

      const pathname = new URL(req.url, 'http://localhost').pathname
      const isContinuation = pathname === '/api/ai/chat/continue'

      if (pathname !== '/api/ai/chat' && !isContinuation) {
        return sendJson(res, 404, {
          ok: false,
          error: {
            code: 'AI_ROUTE_NOT_FOUND',
            message: 'AI endpoint not found.',
          },
        })
      }

      const payload = await readJsonBody(
        req,
        bodyTimeoutMs,
        isContinuation
          ? MAX_CONTINUATION_BODY_BYTES
          : MAX_BODY_BYTES,
      )

      let result

      if (isContinuation) {
        const { messages, partialContent } =
          validateContinuationPayload(payload)

        result = await requestGroqContinuation({
          messages,
          partialContent,
          env: gatewayEnv,
          fetchImpl,
        })
      } else {
        const messages = validateChatPayload(payload)

        result = await requestGroqChat({
          messages,
          env: gatewayEnv,
          fetchImpl,
        })
      }

      return sendJson(res, 200, {
        ok: true,
        content: result.content,
        model: result.model,
        finishReason: result.finishReason,
        complete: result.complete,
      })

    } catch (error) {
      if (error instanceof AIGatewayError) {
        return sendJson(res, error.status, {
          ok: false,
          error: {
            code: error.code,
            message: error.message,
          },
        })
      }

      return sendJson(res, 500, {
        ok: false,
        error: {
          code: 'AI_INTERNAL_ERROR',
          message: 'An unexpected error occurred.',
        },
      })
    }
  }
}
