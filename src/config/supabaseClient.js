import { AuthClient } from '@supabase/auth-js'

let clientPromise = null

export async function getSupabaseClient() {
  const config =
    typeof __OFFICE_PUBLIC_CONFIG__ !== 'undefined'
      ? __OFFICE_PUBLIC_CONFIG__
      : null

  // Local mode must not initialize or import the Auth SDK.
  if (!config || config.mode !== 'cloud') {
    return null
  }

  if (!config.supabaseUrl || !config.supabasePublicKey) {
    throw new Error(
      'Cloud mode requires a valid public Supabase URL and key.',
    )
  }

  if (!clientPromise) {
    clientPromise = Promise.resolve().then(() => {
      const baseUrl = new URL(config.supabaseUrl)
      const storageKey = `sb-${baseUrl.hostname.split('.')[0]}-auth-token`

      return {
        auth: new AuthClient({
          url: new URL('auth/v1', baseUrl).href,
          headers: {
            Authorization: `Bearer ${config.supabasePublicKey}`,
            apikey: config.supabasePublicKey,
          },
          storageKey,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
          flowType: 'implicit',
        }),
      }
    }).catch((error) => {
      clientPromise = null
      throw error
    })
  }

  return clientPromise
}