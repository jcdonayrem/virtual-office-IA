import { createServer, request } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAIChatHandler } from '../src/server/aiHttp.mjs'
import { closeUnreadRequest } from '../src/server/transport.mjs'

const configuredEnv = {
  GROQ_API_KEY: 'test-secret',
  GROQ_MODEL: 'test-model',
}

const validPayload = {
  messages: [{ role: 'user', content: 'Hola' }],
}

let server
let baseUrl
let fetchImpl

beforeEach(async () => {
  fetchImpl = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      model: 'test-model',
      choices: [{
  message: { content: 'Hola. ¿En qué puedo ayudarte?' },
  finish_reason: 'stop',
}],
    }),
  })

  const handler = createAIChatHandler({
    env: configuredEnv,
    fetchImpl,
    bodyTimeoutMs: 50,
  })

  server = createServer((req, res) => {
if (
  req.url === '/api/ai/chat' ||
  req.url === '/api/ai/chat/continue'
) {
      closeUnreadRequest(req, res)
      Object.defineProperty(req, 'authContext', {
  configurable: true,
  set(value) {
    capturedAuthContext = value
    Object.defineProperty(req, 'authContext', {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    })
  },
})
      void handler(req, res)
      return
    }

    res.writeHead(404).end()
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

afterEach(async () => {
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve))
  }
})

function headers(extra = {}) {
  return {
    Origin: baseUrl,
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json',
    ...extra,
  }
}

function post(body = validPayload, extraHeaders = {}) {
  return fetch(`${baseUrl}/api/ai/chat`, {
    method: 'POST',
    headers: headers(extraHeaders),
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function postContinuation(body, extraHeaders = {}) {
  return fetch(`${baseUrl}/api/ai/chat/continue`, {
    method: 'POST',
    headers: headers(extraHeaders),
    body: JSON.stringify(body),
  })
}

function postWithoutFetchMetadata(body = validPayload, extraHeaders = {}) {
  return fetch(`${baseUrl}/api/ai/chat`, {
    method: 'POST',
    headers: {
      Origin: baseUrl,
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('AI chat HTTP handler', () => {
  it('returns the provider response for a valid same-origin request', async () => {
    const response = await post()
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({
      ok: true,
      content: 'Hola. ¿En qué puedo ayudarte?',
      model: 'test-model',
      finishReason: 'stop',
      complete: true,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })


    it('returns partial provider content when output token limit is reached', async () => {
      fetchImpl.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          model: 'test-model',
          choices: [{
            message: { content: 'Respuesta parcial del modelo...' },
            finish_reason: 'length',
          }],
        }),
      })

      const response = await post()
      const body = await response.json()

      expect(response.status).toBe(200)
      expect(body).toEqual({
        ok: true,
        content: 'Respuesta parcial del modelo...',
        model: 'test-model',
        finishReason: 'length',
        complete: false,
      })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('continues a partial response with the supplied conversation context', async () => {
      const payload = {
        mode: 'continue',
        messages: validPayload.messages,
        partialContent: 'El margen bruto fue del 25%.',
      }

      const response = await postContinuation(payload)
      const body = await response.json()

      expect(response.status).toBe(200)
      expect(body).toMatchObject({
        ok: true,
        content: 'Hola. ¿En qué puedo ayudarte?',
        complete: true,
      })

      const requestBody = JSON.parse(fetchImpl.mock.calls[0][1].body)

      expect(requestBody.messages.slice(1)).toEqual([
        ...validPayload.messages,
        {
          role: 'assistant',
          content: payload.partialContent,
        },
        expect.objectContaining({
          role: 'user',
          content: expect.stringContaining('No repitas contenido ya escrito.'),
        }),
      ])
    })

    it('accepts continuation bodies larger than the normal 16 KB limit', async () => {
      const payload = {
        mode: 'continue',
        messages: validPayload.messages,
        partialContent: 'x'.repeat(17 * 1024),
      }

      const response = await postContinuation(payload)

      expect(response.status).toBe(200)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

  it('rejects requests without an Origin header', async () => {
    const response = await post(validPayload, {
      Origin: '',
    })

    expect(response.status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects cross-origin requests', async () => {
    const response = await post(validPayload, {
      Origin: 'https://attacker.example',
    })

    expect(response.status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects requests with a cross-site Fetch Metadata header', async () => {
    const response = await post(validPayload, {
      'Sec-Fetch-Site': 'cross-site',
    })

    expect(response.status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('accepts a same-origin Referer when Fetch Metadata is absent', async () => {
    const response = await postWithoutFetchMetadata(validPayload, {
      Referer: `${baseUrl}/`,
    })

    expect(response.status).toBe(200)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('rejects a missing or cross-origin Referer when Fetch Metadata is absent', async () => {
    const missingReferer = await postWithoutFetchMetadata(validPayload)

    expect(missingReferer.status).toBe(403)

    const crossOriginReferer = await postWithoutFetchMetadata(validPayload, {
      Referer: 'https://attacker.example/',
    })

    expect(crossOriginReferer.status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects methods other than POST', async () => {
    const response = await fetch(`${baseUrl}/api/ai/chat`)

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects non-JSON content types', async () => {
    const response = await post(validPayload, {
      'Content-Type': 'text/plain',
    })

    expect(response.status).toBe(415)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON', async () => {
    const response = await post('{')
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.error.code).toBe('AI_INVALID_JSON')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects bodies larger than 16 KB', async () => {
    const response = await post({
      ...validPayload,
      extra: 'x'.repeat(17 * 1024),
    })

    const body = await response.json()

    expect(response.status).toBe(413)
    expect(body.error.code).toBe('AI_REQUEST_TOO_LARGE')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('returns a controlled validation error for invalid chat payloads', async () => {
    const response = await post({
      messages: [{ role: 'system', content: 'Forbidden' }],
    })

    expect(response.status).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('limits each client to five requests per minute', async () => {
    const responses = []

    for (let index = 0; index < 6; index += 1) {
      responses.push(await post())
    }

    expect(responses.slice(0, 5).map((response) => response.status))
      .toEqual([200, 200, 200, 200, 200])

    expect(responses[5].status).toBe(429)
    expect(fetchImpl).toHaveBeenCalledTimes(5)
  })

  it('does not expose provider configuration or internal errors', async () => {
    fetchImpl.mockRejectedValueOnce(new Error('test-secret internal detail'))

    const response = await post()
    const body = await response.text()

    expect(response.status).toBe(502)
    expect(body).not.toContain('test-secret')
    expect(body).not.toContain('internal detail')
  })

  it('rejects incomplete request bodies after the configured timeout', async () => {
    const responsePromise = new Promise((resolve, reject) => {
      const req = request(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          ...headers(),
          'Content-Length': '100',
        },
      }, resolve)

      req.on('error', reject)
      req.write('{"messages":')
    })

    const response = await responsePromise
    let responseBody = ''

    for await (const chunk of response) {
      responseBody += chunk
    }

    expect(response.statusCode).toBe(408)
    expect(JSON.parse(responseBody)).toMatchObject({
      ok: false,
      error: { code: 'AI_BODY_TIMEOUT' },
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

async function postCloud({ authorization, authVerifier, mode = 'cloud', authMode = mode } = {}) {
  const cloudFetchImpl = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      model: 'test-model',
      choices: [{
        message: { content: 'Respuesta Cloud' },
        finish_reason: 'stop',
      }],
    }),
  })

  const verifier = authVerifier || vi.fn().mockResolvedValue({ userId: 'test-user-id' })

  const handler = createAIChatHandler({
    env: {
      ...configuredEnv,
      VIRTUAL_OFFICE_MODE: mode,
    },
    authMode,
    authVerifier: verifier,
    fetchImpl: cloudFetchImpl,
  })

  let capturedAuthContext = null

    const cloudServer = createServer((req, res) => {
    if (
  req.url === '/api/ai/chat' ||
  req.url === '/api/ai/chat/continue'
    ) {
      Object.defineProperty(req, 'authContext', {
        configurable: true,
        set(value) {
          capturedAuthContext = value
          Object.defineProperty(req, 'authContext', {
            configurable: true,
            enumerable: true,
            writable: true,
            value,
          })
        },
      })

      closeUnreadRequest(req, res)
      void handler(req, res)
      return
    }

    res.writeHead(404).end()
  })

  await new Promise((resolve) =>
    cloudServer.listen(0, '127.0.0.1', resolve),
  )

  try {
    const url = `http://127.0.0.1:${cloudServer.address().port}`
    const extraHeaders = authorization
      ? { Authorization: authorization }
      : {}

    const response = await fetch(`${url}/api/ai/chat`, {
      method: 'POST',
      headers: {
        Origin: url,
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      body: JSON.stringify(validPayload),
    })

    return {
      response,
      body: await response.json(),
      verifier,
      cloudFetchImpl,
      capturedAuthContext,
    }
  } finally {
    await new Promise((resolve) => cloudServer.close(resolve))
  }
}

describe('AI chat HTTP handler — Cloud authentication', () => {
  it('normalizes the Cloud authentication mode', async () => {
    const result = await postCloud({
      authorization: 'Bearer valid-test-token',
      mode: ' CLOUD ',
      authMode: ' CLOUD ',
    })

    expect(result.response.status).toBe(200)
    expect(result.verifier).toHaveBeenCalledWith('valid-test-token')
  })

  it('rejects requests without an access token', async () => {
    const result = await postCloud()

    expect(result.response.status).toBe(401)
    expect(result.body.error.code).toBe('AUTH_REQUIRED')
    expect(result.verifier).not.toHaveBeenCalled()
    expect(result.cloudFetchImpl).not.toHaveBeenCalled()
  })

  it('rejects malformed authorization headers', async () => {
    const result = await postCloud({
      authorization: 'Basic invalid-token',
    })

    expect(result.response.status).toBe(401)
    expect(result.body.error.code).toBe('AUTH_INVALID')
    expect(result.verifier).not.toHaveBeenCalled()
    expect(result.cloudFetchImpl).not.toHaveBeenCalled()
  })

  it('rejects authentication when the verifier returns an empty userId', async () => {
    const authVerifier = vi.fn().mockResolvedValue({ userId: '   ' })

    const result = await postCloud({
      authorization: 'Bearer test-token',
      authVerifier,
    })

    expect(result.response.status).toBe(401)
    expect(result.body.error.code).toBe('AUTH_INVALID')
    expect(authVerifier).toHaveBeenCalledWith('test-token')
    expect(result.cloudFetchImpl).not.toHaveBeenCalled()
  })

  it('rejects authentication when the verifier throws', async () => {
    const authVerifier = vi.fn().mockRejectedValue(
      new Error('Internal authentication detail'),
    )

    const result = await postCloud({
      authorization: 'Bearer test-token',
      authVerifier,
    })

    expect(result.response.status).toBe(401)
    expect(result.body.error.code).toBe('AUTH_INVALID')
    expect(result.body.error.message).not.toContain(
      'Internal authentication detail',
    )
    expect(result.cloudFetchImpl).not.toHaveBeenCalled()
  })

  it('accepts a valid access token and calls the AI provider', async () => {
    const authVerifier = vi.fn().mockResolvedValue({ userId: 'test-user-id' })

    const result = await postCloud({
      authorization: 'Bearer valid-test-token',
      authVerifier,
    })

      expect(result.response.status).toBe(200)
    expect(result.body.content).toBe('Respuesta Cloud')
    expect(authVerifier).toHaveBeenCalledWith('valid-test-token')

    expect(result.capturedAuthContext).toEqual({ userId: 'test-user-id' })
    expect(Object.isFrozen(result.capturedAuthContext)).toBe(true)
    expect(Object.keys(result.capturedAuthContext)).toEqual(['userId'])

    expect(result.cloudFetchImpl).toHaveBeenCalledTimes(1)
  })
})
