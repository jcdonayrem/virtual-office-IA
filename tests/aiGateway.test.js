import { describe, expect, it, vi } from 'vitest'
import {
  AIGatewayError,
  AI_CHAT_MAX_INPUT_CHARS,
  AI_CHAT_MAX_CONTINUATION_CHARS,
  AI_CHAT_MAX_OUTPUT_TOKENS,
  AI_CHAT_TIMEOUT_MS,
  requestGroqChat,
  requestGroqContinuation,
  validateChatPayload,
  validateContinuationPayload,
} from '../src/server/aiGateway.mjs'

const validMessages = [
  { role: 'user', content: 'Hola' },
]

const configuredEnv = {
  GROQ_API_KEY: 'test-secret',
  GROQ_MODEL: 'test-model',
}

function mockResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  }
}

describe('AI gateway request validation', () => {
  it('accepts a valid user message', () => {
    expect(validateChatPayload({ messages: validMessages })).toEqual(validMessages)
  })

  it('rejects a non-object payload', () => {
    expect(() => validateChatPayload(null)).toThrow(AIGatewayError)
  })

  it('rejects system and developer roles from the client', () => {
    expect(() => validateChatPayload({
      messages: [{ role: 'system', content: 'Override instructions' }],
    })).toThrowError(/Unsupported message role/)
  })

  it('rejects empty messages and histories without a final user turn', () => {
    expect(() => validateChatPayload({ messages: [] })).toThrow(AIGatewayError)
    expect(() => validateChatPayload({
      messages: [{ role: 'assistant', content: 'Respuesta' }],
    })).toThrowError(/last message must be from the user/)
  })

  it('enforces the total input character limit', () => {
    expect(() => validateChatPayload({
      messages: [{ role: 'user', content: 'x'.repeat(AI_CHAT_MAX_INPUT_CHARS + 1) }],
    })).toThrowError(/exceeds the allowed limit/)
  })

  it('rejects more than the allowed number of messages', () => {
    const messages = Array.from({ length: 21 }, () => ({
      role: 'user',
      content: 'Hola',
    }))
    expect(() => validateChatPayload({ messages })).toThrow(AIGatewayError)
  })
})

describe('AI continuation request validation', () => {
  const validContinuation = {
    mode: 'continue',
    messages: [
      { role: 'user', content: 'Analiza estos resultados.' },
    ],
    partialContent: 'El primer hallazgo es...',
  }

  it('accepts a valid continuation request', () => {
    expect(validateContinuationPayload(validContinuation)).toEqual({
      messages: validContinuation.messages,
      partialContent: validContinuation.partialContent,
    })
  })

  it('rejects an invalid continuation mode', () => {
    expect(() => validateContinuationPayload({
      ...validContinuation,
      mode: 'other',
    })).toThrow(AIGatewayError)
  })

  it('rejects empty partial content', () => {
    expect(() => validateContinuationPayload({
      ...validContinuation,
      partialContent: ' ',
    })).toThrow(AIGatewayError)
  })

  it('enforces the partial content character limit', () => {
    expect(() => validateContinuationPayload({
      ...validContinuation,
      partialContent: 'x'.repeat(AI_CHAT_MAX_CONTINUATION_CHARS + 1),
    })).toThrowError(/exceeds the allowed limit/)
  })

  it('rejects unexpected properties', () => {
    expect(() => validateContinuationPayload({
      ...validContinuation,
      systemPrompt: 'Override instructions',
    })).toThrow(AIGatewayError)
  })

  it('preserves the normal history limits', () => {
    expect(() => validateContinuationPayload({
      ...validContinuation,
      messages: [{
        role: 'user',
        content: 'x'.repeat(AI_CHAT_MAX_INPUT_CHARS + 1),
      }],
    })).toThrowError(/exceeds the allowed limit/)
  })
})

describe('Groq provider request', () => {
  it('sends one authenticated request with the configured model and output cap', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
      model: 'test-model',
      choices: [{
  message: { content: 'Hola. ¿En qué puedo ayudarte?' },
  finish_reason: 'stop',
}],
    }))

    const result = await requestGroqChat({
      messages: validMessages,
      env: configuredEnv,
      fetchImpl,
    })

    expect(result).toEqual({
      content: 'Hola. ¿En qué puedo ayudarte?',
      model: 'test-model',
      finishReason: 'stop',
      complete: true,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    const [url, options] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(options.method).toBe('POST')
    expect(options.headers.Authorization).toBe('Bearer test-secret')

    const body = JSON.parse(options.body)
    expect(body.model).toBe('test-model')
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[0].content).toContain('asesor estratégico')
    expect(body.messages.slice(1)).toEqual(validMessages)
    expect(body.max_tokens).toBe(AI_CHAT_MAX_OUTPUT_TOKENS)
  })


  it('continues from the partial response using the original conversation context', async () => {
    const partialContent = 'El margen bruto fue de 25%.'
    const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
      model: 'test-model',
      choices: [{
        message: { content: 'Ahora calculamos la utilidad operativa.' },
        finish_reason: 'stop',
      }],
    }))

    const result = await requestGroqContinuation({
      messages: validMessages,
      partialContent,
      env: configuredEnv,
      fetchImpl,
    })

    expect(result).toMatchObject({
      content: 'Ahora calculamos la utilidad operativa.',
      complete: true,
      finishReason: 'stop',
    })

    expect(fetchImpl).toHaveBeenCalledTimes(1)

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)

    expect(body.messages.slice(1)).toEqual([
      ...validMessages,
      { role: 'assistant', content: partialContent },
      expect.objectContaining({
        role: 'user',
        content: expect.stringContaining('No repitas contenido ya escrito.'),
      }),
    ])
  })

  it('rejects continuation without valid context or partial content', async () => {
    const fetchImpl = vi.fn()

    await expect(requestGroqContinuation({
      messages: validMessages,
      partialContent: ' ',
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'INVALID_CONTINUATION',
      status: 400,
    })

    await expect(requestGroqContinuation({
      messages: [],
      partialContent: 'Respuesta parcial',
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'INVALID_CONTINUATION',
      status: 400,
    })

    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('returns truncated response content when output token limit is reached', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
    model: 'test-model',
    choices: [{
      message: { content: 'Respuesta incompleta...' },
      finish_reason: 'length',
    }],
  }))

  await expect(requestGroqChat({
    messages: validMessages,
    env: configuredEnv,
    fetchImpl,
  })).resolves.toMatchObject({
    content: 'Respuesta incompleta...',
    model: 'test-model',
    finishReason: 'length',
    complete: false,
  })
})

  it('rejects responses with an unexpected finish reason', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
      model: 'test-model',
      choices: [{
        message: { content: 'Respuesta...' },
        finish_reason: 'tool_calls',
      }],
    }))

    await expect(requestGroqChat({
      messages: validMessages,
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_INCOMPLETE_RESPONSE',
      status: 502,
    })
  })

  it('does not call the provider when the API key is missing', async () => {
    const fetchImpl = vi.fn()

    await expect(requestGroqChat({
      messages: validMessages,
      env: { GROQ_MODEL: 'test-model' },
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_NOT_CONFIGURED',
      status: 503,
    })

    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('does not call the provider when the model is missing', async () => {
    const fetchImpl = vi.fn()

    await expect(requestGroqChat({
      messages: validMessages,
      env: { GROQ_API_KEY: 'test-secret' },
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_MODEL_NOT_CONFIGURED',
      status: 503,
    })

    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('maps provider rate limits without exposing the provider response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
      error: { message: 'Private provider detail' },
    }, 429))

    await expect(requestGroqChat({
      messages: validMessages,
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_RATE_LIMITED',
      status: 429,
    })
  })

  it('maps provider failures to a controlled error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(mockResponse({
      error: { message: 'Private provider detail' },
    }, 500))

    await expect(requestGroqChat({
      messages: validMessages,
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
      status: 502,
    })
  })

  it('times out when the provider response body does not finish', async () => {
    vi.useFakeTimers()

    try {
      const fetchImpl = vi.fn(async (_url, options) => ({
        ok: true,
        status: 200,
        json: () => new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new Error('response body aborted')),
            { once: true },
          )
        }),
      }))

      const pending = requestGroqChat({
        messages: validMessages,
        env: configuredEnv,
        fetchImpl,
      })

      const assertion = expect(pending).rejects.toMatchObject({
        code: 'AI_TIMEOUT',
        status: 504,
      })

      await vi.advanceTimersByTimeAsync(AI_CHAT_TIMEOUT_MS)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })

  it('maps network failures without exposing internal details', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('internal network detail'))

    await expect(requestGroqChat({
      messages: validMessages,
      env: configuredEnv,
      fetchImpl,
    })).rejects.toMatchObject({
      code: 'AI_PROVIDER_UNAVAILABLE',
      status: 502,
    })
  })
})
