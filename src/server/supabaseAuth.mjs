import { OFFICE_PUBLIC_CONFIG } from './env.mjs'

let clientPromise = null

export async function verifySupabaseAccessToken(accessToken) {
  if (
    OFFICE_PUBLIC_CONFIG.mode !== 'cloud' ||
    !OFFICE_PUBLIC_CONFIG.supabaseUrl ||
    !OFFICE_PUBLIC_CONFIG.supabasePublicKey
  ) {
      return null
  }

  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) =>
        createClient(
          OFFICE_PUBLIC_CONFIG.supabaseUrl,
          OFFICE_PUBLIC_CONFIG.supabasePublicKey,
          {
            auth: {
              autoRefreshToken: false,
              persistSession: false,
              detectSessionInUrl: false,
            },
          },
        ),
      )
      .catch((error) => {
        clientPromise = null
        throw error
      })
  }

  const client = await clientPromise
  const { data, error } = await client.auth.getUser(accessToken)

  const userId = data?.user?.id

  return !error && typeof userId === 'string' && userId.trim()
    ? { userId }
    : null
}
