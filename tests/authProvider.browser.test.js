import { afterAll, beforeAll, describe, it } from 'vitest'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { chromium, expect } from 'playwright/test'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = mkdtempSync(path.join(ROOT, 'tests', '.auth-provider-'))
const authPath = path.join(ROOT, 'src/components/AuthProvider.jsx').replaceAll('\\', '/')

let server
let browser
let baseURL

const mockClientPlugin = {
  name: 'auth-provider-test-client',
  enforce: 'pre',

  resolveId(source, importer) {
    if (
      (
        source === '../config/supabaseClient' &&
        importer?.endsWith('/AuthProvider.jsx')
      ) ||
      (
        source === '../config/supabaseClient.js' &&
        importer?.endsWith('/AIChat.jsx')
      )
    ) {
      return '\0auth-provider-test-client'
    }

    return null
  },

  load(id) {
    if (id !== '\0auth-provider-test-client') return null

    return `
      export async function getSupabaseClient() {
        if (window.__AUTH_TEST_MODE__ === 'local') return null
        return window.__AUTH_TEST_CLIENT__
      }
    `
  },
}

const mockBrowserClient = () => {
  const listeners = new Set()

  const emit = (event, session) => {
    for (const callback of listeners) callback(event, session)
  }

  window.__AUTH_TEST_CLIENT__ = {
    auth: {
      onAuthStateChange(callback) {
        listeners.add(callback)

        const subscription = {
          unsubscribe() {
            listeners.delete(callback)
          },
        }

        return { data: { subscription } }
      },

      getSession() {
        if (window.__AUTH_RACE__) {
          window.__AUTH_SESSION_PENDING__ = true

          return new Promise((resolve) => {
            window.__AUTH_RESOLVE_SESSION__ = () => {
              resolve({
                data: { session: null },
                error: null,
              })
            }
          })
        }

        return Promise.resolve({
          data: { session: null },
          error: null,
        })
      },

      async signInWithPassword() {
        const session = { access_token: 'test-token' }
        emit('SIGNED_IN', session)

        return {
          data: { session },
          error: null,
        }
      },

      async signOut() {
        emit('SIGNED_OUT', null)
        return { error: null }
      },
    },
  }

  window.__AUTH_TEST_LISTENERS__ = listeners
}

async function newPage({ mode = 'cloud', race = false } = {}) {
  const page = await browser.newPage()

  page.on('pageerror', (error) => {
    console.error('[Browser pageerror]', error.message)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') {
      console.error('[Browser console]', message.text())
    }
  })
  page.on('requestfailed', (request) => {
    console.error('[Browser request failed]', request.url(), request.failure()?.errorText)
  })

  await page.addInitScript(({ mode, race }) => {
    window.__AUTH_TEST_MODE__ = mode
    window.__AUTH_RACE__ = race
    window.__AUTH_SESSION__ = null
    window.__AUTH_SIGN_OUT_SCOPES__ = []

    const listeners = new Set()

    const emit = (event, session) => {
      window.__AUTH_SESSION__ = session
      for (const callback of listeners) callback(event, session)
    }

    window.__AUTH_TEST_CLIENT__ = {
      auth: {
        onAuthStateChange(callback) {
          listeners.add(callback)

          return {
            data: {
              subscription: {
                unsubscribe() {
                  listeners.delete(callback)
                },
              },
            },
          }
        },

        getSession() {
          if (window.__AUTH_RACE__) {
            window.__AUTH_SESSION_PENDING__ = true

            return new Promise((resolve) => {
              window.__AUTH_RESOLVE_SESSION__ = () => {
                resolve({
                  data: { session: window.__AUTH_SESSION__ },
                  error: null,
                })
              }
            })
          }

          return Promise.resolve({
            data: { session: window.__AUTH_SESSION__ },
            error: null,
          })
        },

        async signInWithPassword() {
          const session = { access_token: 'test-token' }
          emit('SIGNED_IN', session)
          return { data: { session }, error: null }
        },

        async signOut(options) {
          window.__AUTH_SIGN_OUT_SCOPES__.push(options?.scope ?? 'global')
          emit('SIGNED_OUT', null)
          return { error: null }
        },
      },
    }

    window.__AUTH_TEST_LISTENERS__ = listeners
  }, { mode, race })

  await page.route('**/api/lang', (route) =>
    route.fulfill({ status: 404, body: '' }),
  )

  return page
}

beforeAll(async () => {
  mkdirSync(tempRoot, { recursive: true })

  writeFileSync(
    path.join(tempRoot, 'index.html'),
    '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/entry.jsx"></script></body></html>',
  )

  writeFileSync(
    path.join(tempRoot, 'entry.jsx'),
    `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { StrictMode } from 'react'
      import AuthProvider from '${authPath}'
      import AIChat from '${path.join(ROOT, 'src/components/AIChat.jsx').replaceAll('\\', '/')}'

      function App() {
        return (
          <>
            <div data-testid="office-ready">Office ready</div>
            <AIChat />
          </>
        )
      }

      createRoot(document.getElementById('root')).render(
        <StrictMode>
          <AuthProvider>
            <App />
          </AuthProvider>
        </StrictMode>
      )
    `,
  )

  server = await createServer({
    configFile: false,
    root: tempRoot,
    plugins: [react(), mockClientPlugin],
    define: {
      __OFFICE_PUBLIC_CONFIG__: JSON.stringify({
        mode: 'cloud',
        supabaseUrl: 'https://test-project.supabase.co',
        supabasePublicKey: 'test-public-key',
      }),
    },
    optimizeDeps: {
      include: ['react', 'react-dom/client'],
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
    },
    logLevel: 'silent',
  })

  await server.listen()

  const address = server.httpServer.address()
  baseURL = `http://127.0.0.1:${address.port}`

  browser = await chromium.launch({ headless: true })
}, 30_000)

afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(tempRoot, { recursive: true, force: true })
}, 30_000)

describe('AuthProvider — Chromium', () => {
  it('Local: muestra la aplicación sin solicitar autenticación', async () => {
    const page = await newPage({ mode: 'local' })

    try {
      await page.goto(baseURL)

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await expect(
        page.getByRole('button', { name: 'Sign out' }),
      ).toHaveCount(0)

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toHaveCount(0)
    } finally {
      await page.close()
    }
  })

  it('Cloud: permite login y logout', async () => {
    const page = await newPage()

    try {
      await page.goto(baseURL)

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toBeVisible()

      await page.getByLabel('Email address').fill('test@example.com')
      await page.getByLabel('Password').fill('test-password')
      await page.getByRole('button', { name: 'Sign in' }).click()

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await expect(
        page.getByRole('button', { name: 'Sign out' }),
      ).toBeVisible()

      await page.getByRole('button', { name: 'Sign out' }).click()

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toBeVisible()
    } finally {
      await page.close()
    }
  })

  it('Cloud: respeta el idioma tradicional chino', async () => {
    const page = await newPage()

    try {
      await page.goto(`${baseURL}/?lang=zh-TW`)

      await expect(
        page.getByRole('heading', { name: '登入' }),
      ).toBeVisible()

      await expect(
        page.getByLabel('電子郵件地址'),
      ).toBeVisible()
    } finally {
      await page.close()
    }
  })

  it('StrictMode: mantiene una sola suscripción activa', async () => {
    const page = await newPage()

    try {
      await page.goto(baseURL)

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toBeVisible()

      const activeSubscriptions = await page.evaluate(
        () => window.__AUTH_TEST_LISTENERS__.size,
      )

      expect(activeSubscriptions).toBe(1)
    } finally {
      await page.close()
    }
  })
  it('AIChat: invalida la sesión local cuando el backend responde AUTH_INVALID', async () => {
    const page = await newPage()

    try {
      await page.route('**/api/ai/chat', (route) =>
        route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: false,
            error: {
              code: 'AUTH_INVALID',
              message: 'The sign-in session is invalid or expired.',
            },
          }),
        }),
      )

      await page.goto(baseURL)

      await page.getByLabel('Email address').fill('test@example.com')
      await page.getByLabel('Password').fill('test-password')
      await page.getByRole('button', { name: 'Sign in' }).click()

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await page.getByRole('button', { name: 'Open AI chat' }).click()
      await page.getByRole('textbox', { name: 'Message' }).fill('Test invalid session')
      await page.getByRole('button', { name: 'Send message' }).click()

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toBeVisible()

      const signOutScopes = await page.evaluate(
        () => window.__AUTH_SIGN_OUT_SCOPES__,
      )

      expect(signOutScopes).toEqual(['local'])
    } finally {
      await page.close()
    }
  })

  it('AIChat: continúa una respuesta incompleta sin duplicar contenido', async () => {
    const page = await newPage()
    let continuationPayload = null

    const partialContent =
      'Esta es una respuesta parcial que termina en el punto donde debe continuar'

    try {
      await page.route('**/api/ai/chat', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            content: partialContent,
            complete: false,
            finishReason: 'length',
          }),
        }),
      )

      await page.route('**/api/ai/chat/continue', async (route) => {
        continuationPayload = route.request().postDataJSON()

        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            content:
              'punto donde debe continuar sin repetir el contenido anterior.',
            complete: true,
            finishReason: 'stop',
          }),
        })
      })

      await page.goto(baseURL)

      await page.getByLabel('Email address').fill('test@example.com')
      await page.getByLabel('Password').fill('test-password')
      await page.getByRole('button', { name: 'Sign in' }).click()

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await page.getByRole('button', { name: 'Open AI chat' }).click()
      await page.getByRole('textbox', { name: 'Message' }).fill(
        'Explica cómo funciona la continuación.',
      )
      await page.getByRole('button', { name: 'Send message' }).click()

      await expect(
        page.getByRole('button', { name: 'Continue response' }),
      ).toBeVisible()

      await page.getByRole('button', { name: 'Continue response' }).click()

      await expect(
        page.getByText(
          'Esta es una respuesta parcial que termina en el punto donde debe continuar sin repetir el contenido anterior.',
          { exact: true },
        ),
      ).toBeVisible()

      await expect(
        page.getByRole('button', { name: 'Continue response' }),
      ).toHaveCount(0)

      expect(continuationPayload).toMatchObject({
        mode: 'continue',
        partialContent,
      })

      expect(continuationPayload.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: 'Explica cómo funciona la continuación.',
          }),
        ]),
      )
    } finally {
      await page.close()
    }
  })

  it('un evento de autenticación nuevo prevalece sobre getSession pendiente', async () => {
    const page = await newPage({ race: true })

    try {
      await page.goto(baseURL)

      await page.waitForFunction(
        () => window.__AUTH_SESSION_PENDING__ === true,
      )

      await page.evaluate(() => {
        for (const callback of window.__AUTH_TEST_LISTENERS__) {
          callback('SIGNED_IN', { access_token: 'new-session' })
        }
      })

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await page.evaluate(() => {
        window.__AUTH_RESOLVE_SESSION__()
      })

      await expect(
        page.getByTestId('office-ready'),
      ).toBeVisible()

      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toHaveCount(0)
    } finally {
      await page.close()
    }
  })
})
