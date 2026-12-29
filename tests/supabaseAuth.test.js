import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.doUnmock('../src/server/env.mjs')
  vi.doUnmock('@supabase/supabase-js')
  vi.resetModules()
})

async function loadVerifier(config, client) {
  vi.resetModules()

  const createClient = vi.fn(() => client)

  vi.doMock('../src/server/env.mjs', () => ({
    OFFICE_PUBLIC_CONFIG: config,
  }))

  vi.doMock('@supabase/supabase-js', () => ({
    createClient,
  }))

  const { verifySupabaseAccessToken } =
    await import('../src/server/supabaseAuth.mjs')

  return { verifySupabaseAccessToken, createClient }
}

describe('Supabase access token verification', () => {
  it('returns the verified userId in Cloud mode', async () => {
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-123' } },
          error: null,
        }),
      },
    }

    const { verifySupabaseAccessToken, createClient } =
      await loadVerifier({
        mode: 'cloud',
        supabaseUrl: 'https://example.supabase.co',
        supabasePublicKey: 'test-public-key',
      }, client)

    await expect(
      verifySupabaseAccessToken('valid-token'),
    ).resolves.toEqual({ userId: 'user-123' })

    expect(client.auth.getUser).toHaveBeenCalledWith('valid-token')
    expect(createClient).toHaveBeenCalledTimes(1)
  })

  it('returns null when Supabase rejects the token', async () => {
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: new Error('Invalid token'),
        }),
      },
    }

    const { verifySupabaseAccessToken } = await loadVerifier({
      mode: 'cloud',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublicKey: 'test-public-key',
    }, client)

    await expect(
      verifySupabaseAccessToken('invalid-token'),
    ).resolves.toBeNull()
  })

  it('returns null when the verified response has no user ID', async () => {
    const client = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: {} },
          error: null,
        }),
      },
    }

    const { verifySupabaseAccessToken } = await loadVerifier({
      mode: 'cloud',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublicKey: 'test-public-key',
    }, client)

    await expect(
      verifySupabaseAccessToken('token-without-user'),
    ).resolves.toBeNull()
  })

  it('does not initialize Supabase in Local mode', async () => {
    const client = {
      auth: { getUser: vi.fn() },
    }

    const { verifySupabaseAccessToken, createClient } =
      await loadVerifier({
        mode: 'local',
        supabaseUrl: null,
        supabasePublicKey: null,
      }, client)

    await expect(
      verifySupabaseAccessToken('any-token'),
    ).resolves.toBeNull()

    expect(createClient).not.toHaveBeenCalled()
    expect(client.auth.getUser).not.toHaveBeenCalled()
  })
})
