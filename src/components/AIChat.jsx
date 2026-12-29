import React, { useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '../config/supabaseClient.js'
import { AuthContext } from './AuthProvider'

const MAX_MESSAGES = 20
const MAX_CHARS = 4000

function buildRequestHistory(history, userMessage) {
  const messages = [...history, userMessage]

  const totalChars = () =>
    messages.reduce((sum, message) => sum + message.content.length, 0)

  while (
    (messages.length > MAX_MESSAGES || totalChars() > MAX_CHARS) &&
    messages.length > 1
  ) {
    // Elimina siempre el turno completo más antiguo.
    if (
      messages[0].role === 'user' &&
      messages[1]?.role === 'assistant'
    ) {
      messages.splice(0, 2)
    } else {
      break
    }
  }

  return messages
}

export default function AIChat() {
  const auth = React.useContext(AuthContext)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const controllerRef = useRef(null)
  const inFlightRef = useRef(false)

  const label = (key, fallback) => fallback

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, sending, open])

  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  async function sendMessage(event) {
  event?.preventDefault()

  const content = input.trim()
  if (!content || inFlightRef.current) return

  inFlightRef.current = true

  const previousMessages = messages
  const userMessage = { role: 'user', content }
  const requestMessages = buildRequestHistory(previousMessages, userMessage)

  setMessages([...previousMessages, userMessage])
  setInput('')
  setError('')
  setSending(true)

  const controller = new AbortController()
  controllerRef.current = controller

  try {
    const supabase = await getSupabaseClient()
    const requestHeaders = {
      'Content-Type': 'application/json',
    }

    if (supabase) {
      const { data, error } = await supabase.auth.getSession()

      if (error) {
        throw new Error('Could not retrieve the sign-in session.')
      }

      const accessToken = data?.session?.access_token

      if (!accessToken) {
        throw new Error('Please sign in again to use the AI assistant.')
      }

      requestHeaders.Authorization = `Bearer ${accessToken}`
    }

    const response = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify({ messages: requestMessages }),
      signal: controller.signal,
    })

    let data
    try {
      data = await response.json()
    } catch {
      throw new Error(label('invalidResponse', 'The server returned an invalid response.'))
    }

    if (!response.ok || !data?.ok) {
      const authError = ['AUTH_INVALID', 'AUTH_REQUIRED'].includes(
        data?.error?.code,
      )

      if (response.status === 401 && authError) {
        await auth?.invalidateSession?.()
      }

      throw new Error(
        data?.error?.message ||
        label('requestFailed', 'The request could not be completed.')
      )
    }

    if (typeof data.content !== 'string' || !data.content.trim()) {
      throw new Error(label('emptyResponse', 'The assistant returned an empty response.'))
    }

          setMessages([
        ...previousMessages,
        userMessage,
        {
          role: 'assistant',
          content: data.content.trim(),
          requestMessages,
          complete: data.complete !== false,
          continuationCount: 0,
        },
      ])
  } catch (err) {
    // Un envío fallido nunca debe contaminar el historial.
    setMessages(previousMessages)

    if (err.name !== 'AbortError') {
      setError(
        err.message ||
        label('connectionError', 'Could not connect to the AI service.')
      )
      setInput(content)
    }
  } finally {
    inFlightRef.current = false

    if (controllerRef.current === controller) {
      controllerRef.current = null
      setSending(false)
    }
  }
}

    async function continueResponse(index) {
      if (inFlightRef.current) return

      const targetMessage = messages[index]

      if (
        !targetMessage ||
        targetMessage.role !== 'assistant' ||
        targetMessage.complete !== false ||
        (targetMessage.continuationCount ?? 0) >= 3 ||
        !Array.isArray(targetMessage.requestMessages)
      ) {
        return
      }

      inFlightRef.current = true
      setSending(true)
      setError('')

      const controller = new AbortController()
      controllerRef.current = controller

      try {
        const supabase = await getSupabaseClient()
        const headers = {
          'Content-Type': 'application/json',
        }

        if (supabase) {
          const { data: sessionData, error: sessionError } =
            await supabase.auth.getSession()

          if (sessionError) throw sessionError

          const accessToken = sessionData?.session?.access_token

          if (!accessToken) {
            throw new Error(
              label('sessionExpired', 'Your session has expired. Please sign in again.')
            )
          }

          headers.Authorization = `Bearer ${accessToken}`
        }

        const response = await fetch('/api/ai/chat/continue', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mode: 'continue',
            messages: targetMessage.requestMessages,
            partialContent: targetMessage.content,
          }),
          signal: controller.signal,
        })

        let data

        try {
          data = await response.json()
        } catch {
          throw new Error(
            label('invalidResponse', 'The server returned an invalid response.')
          )
        }

        if (!response.ok || !data?.ok) {
          const authError = ['AUTH_INVALID', 'AUTH_REQUIRED'].includes(
            data?.error?.code,
          )

          if (response.status === 401 && authError) {
            await auth?.invalidateSession?.()
          }

          throw new Error(
            data?.error?.message ||
            label('requestFailed', 'The request could not be completed.')
          )
        }

        if (typeof data.content !== 'string' || !data.content.trim()) {
          throw new Error(
            label('emptyResponse', 'The assistant returned an empty response.')
          )
        }

        const continuation = data.content.trim()

        setMessages(currentMessages =>
          currentMessages.map((message, messageIndex) => {
            if (messageIndex !== index) return message

            const existing = message.content
            const maxOverlap = Math.min(existing.length, continuation.length, 2000)
            let overlap = 0

            for (let size = maxOverlap; size >= 24; size--) {
              if (existing.endsWith(continuation.slice(0, size))) {
                overlap = size
                break
              }
            }

            const remaining = continuation.slice(overlap)
            const separator = overlap
              ? ''
              : (/\s$/.test(existing) || /^[,.;:!?)}\]]/.test(remaining))
                ? ''
                : '\n\n'

            return {
              ...message,
              content: existing + separator + remaining,
              complete: data.complete !== false,
              continuationCount: (message.continuationCount ?? 0) + 1,
            }
          })
        )
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(
            err.message ||
            label('connectionError', 'Could not connect to the AI service.')
          )
        }
      } finally {
        inFlightRef.current = false

        if (controllerRef.current === controller) {
          controllerRef.current = null
          setSending(false)
        }
      }
    }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage()
    }
  }

  return (
    <div className="fixed bottom-[4.75rem] right-3 z-[40] flex flex-col items-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label={label('title', 'AI Assistant')}
          className="flex flex-col overflow-hidden w-[min(24rem,calc(100vw-1.5rem))] h-[min(34rem,calc(100dvh-10rem))] rounded-2xl border border-gray-200/80 dark:border-gray-700/80 bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl shadow-2xl"
        >
          <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-200/80 dark:border-gray-700/80">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 shrink-0 rounded-xl bg-[#F5F2EB] dark:bg-gray-800 flex items-center justify-center text-base">
                ✦
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                  {label('title', 'AI Assistant')}
                </h2>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {label('subtitle', 'Your office assistant')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={label('close', 'Close chat')}
              className="w-8 h-8 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-100 dark:hover:bg-gray-800 transition-colors motion-reduce:transition-none"
            >
              <span aria-hidden="true">×</span>
            </button>
          </header>

          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-3"
          >
            {messages.length === 0 && (
              <div className="h-full min-h-32 flex flex-col items-center justify-center text-center px-5">
                <div className="text-2xl mb-3 text-gray-400 dark:text-gray-500">✦</div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  {label('welcome', 'How can I help you?')}
                </p>
                <p className="text-xs mt-1.5 text-gray-500 dark:text-gray-400">
                  {label('hint', 'Ask a question to get started.')}
                </p>
              </div>
            )}

              {messages.map((message, index) => (
                <div
                  key={`${index}-${message.role}`}
                  className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className="max-w-[88%]">
                    <div
                      className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        message.role === 'user'
                          ? 'bg-[#34465A] text-white rounded-br-md'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-100 rounded-bl-md'
                      }`}
                    >
                      {message.content}
                    </div>

                    {message.role === 'assistant' &&
                      message.complete === false &&
                      (message.continuationCount ?? 0) < 3 && (
                        <button
                          type="button"
                          onClick={() => continueResponse(index)}
                          disabled={sending}
                          className="mt-2 text-xs font-medium text-[#34465A] dark:text-gray-300 hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {label('continue', 'Continue response')}
                        </button>
                      )}
                  </div>
                </div>
              ))}

            {sending && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md bg-gray-100 dark:bg-gray-800 px-3.5 py-2.5 text-sm text-gray-500 dark:text-gray-400">
                  {label('thinking', 'Thinking…')}
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl px-3 py-2"
              >
                {error}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={sendMessage}
            className="border-t border-gray-200/80 dark:border-gray-700/80 p-3"
          >
            <div className="flex items-end gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950/60 p-2 focus-within:border-[#8292A3] dark:focus-within:border-gray-500 transition-colors motion-reduce:transition-none">
              <textarea
                ref={inputRef}
                value={input}
                onChange={event => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={MAX_CHARS}
                rows={1}
                disabled={sending}
                placeholder={label('placeholder', 'Write a message…')}
                aria-label={label('messageInput', 'Message')}
                className="flex-1 min-w-0 max-h-28 resize-y bg-transparent px-1 py-1.5 text-sm text-gray-800 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label={label('send', 'Send message')}
                className="w-9 h-9 shrink-0 rounded-lg bg-[#34465A] hover:bg-[#415970] text-white flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none"
              >
                <span aria-hidden="true" className="text-base">↑</span>
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[10px] text-gray-400 dark:text-gray-500">
              {label('sendHint', 'Enter to send · Shift + Enter for a new line')}
            </p>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-label={open ? label('close', 'Close chat') : label('open', 'Open AI chat')}
        aria-expanded={open}
        className="w-12 h-12 rounded-2xl bg-[#34465A] hover:bg-[#415970] text-white shadow-lg flex items-center justify-center transition-all duration-200 motion-reduce:transition-none hover:scale-[1.04] active:scale-95"
      >
        {open ? (
          <span aria-hidden="true" className="text-2xl leading-none">×</span>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" />
          </svg>
        )}
      </button>
    </div>
  )
}
