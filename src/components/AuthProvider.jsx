import React, { createContext, useEffect, useState } from 'react'
import { getSupabaseClient } from '../config/supabaseClient'
import { useLocale } from '../i18n'

export const AuthContext = createContext(null)

const COPY = {
  en: {
    title: 'Sign in',
    description: 'Sign in with your organization credentials.',
    email: 'Email address',
    password: 'Password',
    submit: 'Sign in',
    submitting: 'Signing in…',
    loginError: 'Unable to sign in. Check your credentials and try again.',
    loginUnexpected: 'Unable to sign in. Please try again.',
    connecting: 'Connecting to the authentication service…',
    initError: 'Cloud authentication could not be initialized.',
    initHelp: 'Check your Supabase configuration and reload the application.',
    reload: 'Reload',
    logout: 'Sign out',
    logoutError: 'Unable to sign out.',
  },
  'zh-TW': {
    title: '登入',
    description: '請使用您組織的帳戶憑證登入。',
    email: '電子郵件地址',
    password: '密碼',
    submit: '登入',
    submitting: '登入中…',
    loginError: '登入失敗。請檢查您的帳戶資訊後再試一次。',
    loginUnexpected: '無法登入，請稍後再試。',
    connecting: '正在連線至驗證服務…',
    initError: '無法初始化 Cloud 驗證。',
    initHelp: '請檢查 Supabase 設定，然後重新載入應用程式。',
    reload: '重新載入',
    logout: '登出',
    logoutError: '無法登出。',
  },
}

function AuthScreen({ onSignIn, copy }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy) return

    setBusy(true)
    setError('')

    try {
      const result = await onSignIn(email.trim(), password)
      if (result?.error) setError(copy.loginError)
    } catch {
      setError(copy.loginUnexpected)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen w-full flex items-center justify-center bg-[#F5F2EB] dark:bg-[#1a1814] px-5 py-10">
      <section className="w-full max-w-sm rounded-2xl border border-[#ded8cc] dark:border-gray-700 bg-white dark:bg-[#24211c] p-7 shadow-xl">
        <div className="mb-7">
          <p className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[#9a7445]">
            Virtual Office IA
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-gray-900 dark:text-gray-100">
            {copy.title}
          </h1>
          <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
            {copy.description}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="office-email" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {copy.email}
            </label>
            <input
              id="office-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2.5 text-sm text-gray-900 dark:text-gray-100 outline-none focus-visible:ring-2 focus-visible:ring-[#9a7445]"
            />
          </div>

          <div>
            <label htmlFor="office-password" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {copy.password}
            </label>
            <input
              id="office-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2.5 text-sm text-gray-900 dark:text-gray-100 outline-none focus-visible:ring-2 focus-visible:ring-[#9a7445]"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !email.trim() || !password}
            className="w-full rounded-lg bg-[#34465a] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#29394b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9a7445] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? copy.submitting : copy.submit}
          </button>
        </form>
      </section>
    </main>
  )
}

function AuthStatus({ children }) {
  return (
    <main className="min-h-screen w-full flex items-center justify-center bg-[#F5F2EB] dark:bg-[#1a1814] px-5 text-sm text-gray-600 dark:text-gray-300">
      {children}
    </main>
  )
}

export default function AuthProvider({ children }) {
  const lang = useLocale()
  const copy = COPY[lang] || COPY.en

  const [status, setStatus] = useState('loading')
  const [client, setClient] = useState(null)
  const [signOutError, setSignOutError] = useState(false)
  const [signOutBusy, setSignOutBusy] = useState(false)

  useEffect(() => {
    let active = true
    let subscription = null
    let authEventVersion = 0

    getSupabaseClient()
      .then(async (supabase) => {
        if (!active) return

        if (!supabase) {
          setStatus('local')
          return
        }

        setClient(supabase)

        const auth = supabase.auth.onAuthStateChange((_event, session) => {
          authEventVersion += 1
          if (active) {
            setStatus(session ? 'authenticated' : 'unauthenticated')
          }
        })

        subscription = auth.data.subscription

        const versionBeforeSessionCheck = authEventVersion
        const { data, error } = await supabase.auth.getSession()

        if (!active) return
        if (error) throw error

        // A newer auth event takes precedence over the initial session snapshot.
        if (authEventVersion === versionBeforeSessionCheck) {
          setStatus(data.session ? 'authenticated' : 'unauthenticated')
        }
      })
      .catch((error) => {
        console.error(
          '[Office] Cloud authentication initialization failed:',
          error?.name || 'Error',
        )

        subscription?.unsubscribe()
        subscription = null

        if (active) setStatus('error')
      })

    return () => {
      active = false
      subscription?.unsubscribe()
      subscription = null
    }
  }, [])

  async function signIn(email, password) {
    if (!client) return { error: true }
    return client.auth.signInWithPassword({ email, password })
  }

  async function signOut() {
    if (!client || signOutBusy) return

    setSignOutBusy(true)
    setSignOutError(false)

    try {
      const { error } = await client.auth.signOut()
      if (error) setSignOutError(true)
    } catch {
      setSignOutError(true)
    } finally {
      setSignOutBusy(false)
    }
  }

  async function invalidateSession() {
    if (!client) return { error: true }

    try {
      const { error } = await client.auth.signOut({ scope: 'local' })

      if (error) {
        setSignOutError(true)
        return { error: true }
      }

      return { error: false }
    } catch {
      setSignOutError(true)
      return { error: true }
    }
  }

  if (status === 'loading') {
    return <AuthStatus>{copy.connecting}</AuthStatus>
  }

  if (status === 'error') {
    return (
      <AuthStatus>
        <div role="alert" className="max-w-sm text-center">
          <p className="font-semibold text-gray-900 dark:text-gray-100">
            {copy.initError}
          </p>
          <p className="mt-2">{copy.initHelp}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-[#34465a] px-4 py-2 font-semibold text-white"
          >
            {copy.reload}
          </button>
        </div>
      </AuthStatus>
    )
  }

  if (status === 'unauthenticated') {
    return <AuthScreen onSignIn={signIn} copy={copy} />
  }

  if (status === 'local') {
    return (
      <AuthContext.Provider value={null}>
        {children}
      </AuthContext.Provider>
    )
  }

  return (
    <>
       <AuthContext.Provider value={{ invalidateSession }}>
        {children}
      </AuthContext.Provider>
      <div className="fixed right-3 top-3 z-[10000] flex items-center gap-2">
        {signOutError && (
          <span role="alert" className="rounded bg-white/95 px-2 py-1 text-xs text-red-700 shadow">
            {copy.logoutError}
          </span>
        )}
        <button
          type="button"
          onClick={signOut}
          disabled={signOutBusy}
          className="rounded-lg border border-gray-300 bg-white/95 px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9a7445] disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-900/95 dark:text-gray-200"
        >
          {signOutBusy ? '…' : copy.logout}
        </button>
      </div>
    </>
  )
}
