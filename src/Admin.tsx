import { useCallback, useEffect, useState } from 'react'
import { Copy, LogOut, Plus, Trash2 } from 'lucide-react'
import { getSupabase } from './lib/supabase'
import { go } from './lib/navigate'
import { signOut, useSession } from './lib/session'

type Invite = { code: string; note: string; created_at: string; expires_at: string; used_at: string | null }

const statusOf = (invite: Invite) =>
  invite.used_at ? 'Used' : new Date(invite.expires_at) < new Date() ? 'Expired' : 'Available'

// Authorization is enforced by the database (admin_* functions); this page only hides the UI from non-admins.
export default function Admin() {
  const session = useSession()
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [invites, setInvites] = useState<Invite[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')

  const load = useCallback(async () => {
    const { data, error: listError } = await getSupabase().rpc('admin_list_invites')
    if (listError) setError(listError.message)
    else setInvites(data as Invite[])
  }, [])

  useEffect(() => {
    if (session.status === 'signed-out') { go('/login'); return }
    if (session.status !== 'signed-in') return
    getSupabase().rpc('is_platform_admin').then(({ data }) => {
      setIsAdmin(data === true)
      if (data === true) void load()
    })
  }, [session, load])

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    const { error: createError } = await getSupabase().rpc('admin_create_invite', { invite_note: note })
    if (createError) { setError(createError.message); return }
    setNote('')
    await load()
  }

  const revoke = async (code: string) => {
    const { error: revokeError } = await getSupabase().rpc('admin_revoke_invite', { invite_code: code })
    if (revokeError) setError(revokeError.message)
    else await load()
  }

  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code)
    setCopied(code)
    setTimeout(() => setCopied(''), 1500)
  }

  if (isAdmin === null) return <main className="onboarding"><p>Loading…</p></main>
  if (!isAdmin) return <main className="onboarding"><div className="onboarding-card"><h2>Not authorized</h2><p>This page is for AliTapTap admins.</p><button className="wizard-continue" onClick={() => go('/')}>Back home</button><button className="signout-link" onClick={signOut}><LogOut size={14} /> Sign out</button></div></main>

  return <main className="onboarding">
    <div className="admin-shell">
      <button className="signout-link" onClick={signOut}><LogOut size={14} /> Sign out</button>
      <h1>Invitation codes</h1>
      <p className="admin-sub">Each code lets one business create one store. Codes expire after 14 days.</p>
      <form className="admin-form" onSubmit={create}>
        <input value={note} onChange={event => setNote(event.target.value)} maxLength={120} placeholder="Who is it for? e.g. Ley Cafe" />
        <button className="wizard-continue" type="submit"><Plus size={15} /> Generate code</button>
      </form>
      {error && <p className="login-error">{error}</p>}
      <table className="admin-table">
        <thead><tr><th>Code</th><th>For</th><th>Status</th><th>Expires</th><th /></tr></thead>
        <tbody>{invites.map(invite => {
          const status = statusOf(invite)
          return <tr key={invite.code}>
            <td><code>{invite.code}</code></td><td>{invite.note || '—'}</td>
            <td><span className={`admin-status ${status.toLowerCase()}`}>{status}</span></td>
            <td>{new Date(invite.expires_at).toLocaleDateString()}</td>
            <td className="admin-actions">{status === 'Available' && <>
              <button onClick={() => copy(invite.code)} aria-label="Copy code"><Copy size={14} /> {copied === invite.code ? 'Copied' : 'Copy'}</button>
              <button onClick={() => revoke(invite.code)} aria-label="Revoke code"><Trash2 size={14} /></button>
            </>}</td>
          </tr>
        })}</tbody>
      </table>
      {invites.length === 0 && <p className="admin-sub">No codes yet.</p>}
    </div>
  </main>
}
