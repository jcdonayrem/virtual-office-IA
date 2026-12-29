
import { afterEach, describe, expect, it, vi } from 'vitest'

async function getSupabaseClient() {
  const { getSupabaseClient } = await import('../src/config/supabaseClient.js')
  return getSupabaseClient()
}

afterEach(() => {
  vi.doUnmock('@supabase/auth-js')
  vi.resetModules()
  vi.unstubAllGlobals()
})

describe('Supabase browser client', () => {
  it('does not initialize Supabase in Local mode', async () => {
    const AuthClient = vi.fn()

    vi.doMock('@supabase/auth-js', () => ({ AuthClient }))

    vi.stubGlobal('__OFFICE_PUBLIC_CONFIG__', {
      mode: 'local',
      supabaseUrl: null,
      supabasePublicKey: null,
    })

    await expect(getSupabaseClient()).resolves.toBeNull()
    expect(AuthClient).not.toHaveBeenCalled()
  })

  it('creates a client in Cloud mode using only public configuration', async () => {
    const client = {
      getSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn(),
    }
    const AuthClient = vi.fn(function () {
      return client
    })

    vi.doMock('@supabase/auth-js', () => ({ AuthClient }))

    vi.stubGlobal('__OFFICE_PUBLIC_CONFIG__', {
      mode: 'cloud',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublicKey: 'sb_publishable_test_key',
    })

    const result = await getSupabaseClient()

    expect(result.auth).toBe(client)
expect(typeof result.auth.getSession).toBe('function')
    expect(AuthClient).toHaveBeenCalledTimes(1)
  })

  it('rejects incomplete Cloud configuration', async () => {
    vi.stubGlobal('__OFFICE_PUBLIC_CONFIG__', {
      mode: 'cloud',
      supabaseUrl: null,
      supabasePublicKey: null,
    })

    await expect(getSupabaseClient()).rejects.toThrow(
      'Cloud mode requires a valid public Supabase URL and key.',
    )
  })

  it('reuses the same client instance in Cloud mode', async () => {
    const client = {
      getSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn(),
    }
    const AuthClient = vi.fn(function () {
      return client
    })

    vi.doMock('@supabase/auth-js', () => ({ AuthClient }))

    vi.stubGlobal('__OFFICE_PUBLIC_CONFIG__', {
      mode: 'cloud',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublicKey: 'test-public-key',
    })

    const first = await getSupabaseClient()
    const second = await getSupabaseClient()

    expect(first.auth).toBe(client)
expect(second.auth).toBe(client)
    expect(AuthClient).toHaveBeenCalledTimes(1)
  })

  it('retries initialization after a client creation failure', async () => {
    const client = {
      getSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn(),
    }
    const AuthClient = vi.fn()
  .mockImplementationOnce(function () {
    throw new Error('Initialization failed')
  })
  .mockImplementation(function () {
    return client
  })

    vi.doMock('@supabase/auth-js', () => ({ AuthClient }))

    vi.stubGlobal('__OFFICE_PUBLIC_CONFIG__', {
      mode: 'cloud',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublicKey: 'test-public-key',
    })

    const { getSupabaseClient } =
      await import('../src/config/supabaseClient.js')

    await expect(getSupabaseClient()).rejects.toThrow(
      'Initialization failed',
    )

    await expect(getSupabaseClient()).resolves.toEqual({ auth: client })
    expect(AuthClient).toHaveBeenCalledTimes(2)
  })
  })
