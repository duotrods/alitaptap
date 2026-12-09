import { useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { getSupabase } from './supabase'
import { getOwnedStore, type OwnedStore } from './store'
import { go } from './navigate'

export type Session =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: User; store: OwnedStore | null }

export function useSession(): Session {
  const [session, setSession] = useState<Session>({ status: 'loading' })

  useEffect(() => {
    let current = true
    const supabase = getSupabase()

    async function resolve(user: User | null) {
      if (!user) { if (current) setSession({ status: 'signed-out' }); return }
      const store = await getOwnedStore(supabase)
      if (current) setSession({ status: 'signed-in', user, store })
    }

    supabase.auth.getSession().then(({ data }) => resolve(data.session?.user ?? null))
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, authSession) => {
      void resolve(authSession?.user ?? null)
    })

    return () => {
      current = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  return session
}

export function useRedirectIfSignedIn(session: Session) {
  useEffect(() => {
    if (session.status !== 'signed-in') return
    if (session.store) { go('/dashboard/orders'); return }
    // Admins without a store land on /admin; everyone else starts onboarding.
    getSupabase().rpc('is_platform_admin').then(({ data }) => go(data === true ? '/admin' : '/onboarding'))
  }, [session])
}

export async function signOut() {
  await getSupabase().auth.signOut()
  go('/login')
}
