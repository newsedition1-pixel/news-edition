'use client'
import { useState } from 'react'
import Image from 'next/image'
import styles from './UsersManager.module.scss'
import type { User } from '@/lib/db/schema'

interface Props {
  users: User[]
  currentUserId: string
  /** Number of articles (any status) per author id. */
  articleCounts: Record<string, number>
}

// A login name is not a byline: these accounts get a hint to rename them or move their articles.
const GENERIC_NAME = /^(admin|administrator|super ?admin|site ?admin|web ?master|webmaster|root|test|user)$/i

export function UsersManager({ users: initialUsers, currentUserId, articleCounts: initialCounts }: Props) {
  const [users, setUsers] = useState(initialUsers)
  const [counts, setCounts] = useState(initialCounts)
  const [loading, setLoading] = useState<string | null>(null)
  const [passwordTarget, setPasswordTarget] = useState<User | null>(null)
  const [profileTarget, setProfileTarget] = useState<User | null>(null)
  const [moveTarget, setMoveTarget] = useState<User | null>(null)

  const update = async (id: string, data: Record<string, unknown>) => {
    setLoading(id)
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      })
      const json = await res.json()
      if (!res.ok) { alert(json.error || 'Failed'); return }
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...json } : u)))
      return true
    } finally {
      setLoading(null)
    }
  }

  const setRole = (id: string, role: string) => update(id, { role })

  const toggleBan = (user: User) => {
    if (user.banned) {
      update(user.id, { banned: false, banReason: null })
    } else {
      const reason = prompt('Ban reason (optional):') ?? ''
      update(user.id, { banned: true, banReason: reason || null })
    }
  }

  return (
    <>
      <div className={styles.table}>
        <table className={styles.t}>
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Articles</th>
              <th>Role</th>
              <th>Status</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isMe = user.id === currentUserId
              return (
                <tr key={user.id} className={user.banned ? styles.bannedRow : ''}>
                  <td>
                    <div className={styles.userCell}>
                      <div className={styles.avatar}>
                        {user.image
                          ? <Image src={user.image} alt={user.name} width={32} height={32} />
                          : <span>{user.name?.charAt(0)?.toUpperCase()}</span>
                        }
                      </div>
                      <div>
                        <div className={styles.userName}>{user.name} {isMe && <span className={styles.youBadge}>you</span>}</div>
                        {GENERIC_NAME.test(user.name.trim()) && (counts[user.id] ?? 0) > 0 && (
                          <div className={styles.nameHint}>Shown to readers as &quot;NewsEdition Staff&quot;: rename it or move its articles</div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className={styles.email}>
                    {user.email}
                    {user.emailVerified && <span className={styles.verified} title="Verified">✓</span>}
                  </td>
                  <td className={styles.date}>{counts[user.id] ?? 0}</td>
                  <td>
                    {isMe ? (
                      <span className={`${styles.role} ${styles[`role_${user.role}`]}`}>{user.role}</span>
                    ) : (
                      <select
                        value={user.role || 'user'}
                        onChange={(e) => setRole(user.id, e.target.value)}
                        className={styles.roleSelect}
                        disabled={loading === user.id}
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Owner</option>
                      </select>
                    )}
                  </td>
                  <td>
                    {user.banned
                      ? <span className={styles.bannedBadge} title={user.banReason || ''}>Banned</span>
                      : <span className={styles.activeBadge}>Active</span>
                    }
                  </td>
                  <td className={styles.date}>{new Date(user.createdAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        onClick={() => setProfileTarget(user)}
                        className={styles.passwordBtn}
                        disabled={loading === user.id}
                      >
                        Edit profile
                      </button>
                      {(counts[user.id] ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => setMoveTarget(user)}
                          className={styles.passwordBtn}
                          disabled={loading === user.id}
                        >
                          Move articles
                        </button>
                      )}
                    {!isMe && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPasswordTarget(user)}
                          className={styles.passwordBtn}
                          disabled={loading === user.id}
                        >
                          Set password
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleBan(user)}
                          className={`${styles.banBtn} ${user.banned ? styles.unbanBtn : ''}`}
                          disabled={loading === user.id}
                        >
                          {user.banned ? 'Unban' : 'Ban'}
                        </button>
                      </>
                    )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {passwordTarget && (
        <SetPasswordDialog user={passwordTarget} onClose={() => setPasswordTarget(null)} />
      )}

      {profileTarget && (
        <EditProfileDialog
          user={profileTarget}
          onSave={(data) => update(profileTarget.id, data)}
          onClose={() => setProfileTarget(null)}
        />
      )}

      {moveTarget && (
        <MoveArticlesDialog
          user={moveTarget}
          count={counts[moveTarget.id] ?? 0}
          targets={users.filter((u) => u.id !== moveTarget.id && !u.banned && (u.role === 'owner' || u.role === 'admin'))}
          onMoved={(toId, n) => setCounts((c) => ({ ...c, [moveTarget.id]: 0, [toId]: (c[toId] ?? 0) + n }))}
          onClose={() => setMoveTarget(null)}
        />
      )}
    </>
  )
}

function SetPasswordDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (password.length < 8) { setError('Password must be at least 8 characters'); return }
    if (password !== confirm) { setError('Passwords do not match'); return }

    setSaving(true)
    try {
      const res = await fetch(`/api/users/${user.id}/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: password }),
      })
      const json = await res.json()
      if (!res.ok) { setError(json.error || 'Failed to set password'); return }
      setDone(true)
    } catch {
      setError('Failed to set password')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className={styles.dialogTitle}>Password updated</h2>
            <p className={styles.dialogNote}>
              {user.name} has been signed out everywhere and must use the new password to log back in.
            </p>
            <div className={styles.dialogActions}>
              <button type="button" onClick={onClose} className={styles.submitBtn}>Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 className={styles.dialogTitle}>Set password</h2>
            <p className={styles.dialogNote}>
              For <strong>{user.name}</strong> ({user.email}). This signs them out of all devices.
            </p>

            <label className={styles.label} htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={styles.input}
              disabled={saving}
            />

            <label className={styles.label} htmlFor="confirm-password">Confirm password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={styles.input}
              disabled={saving}
            />

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.dialogActions}>
              <button type="button" onClick={onClose} className={styles.cancelBtn} disabled={saving}>Cancel</button>
              <button type="submit" className={styles.submitBtn} disabled={saving}>
                {saving ? 'Saving…' : 'Set password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

function EditProfileDialog({ user, onSave, onClose }: {
  user: User
  onSave: (data: { name: string; bio: string }) => Promise<boolean | undefined>
  onClose: () => void
}) {
  const [name, setName] = useState(user.name)
  const [bio, setBio] = useState(user.bio ?? '')
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    const ok = await onSave({ name, bio })
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={submit}>
          <h2 className={styles.dialogTitle}>Edit public profile</h2>
          <p className={styles.dialogNote}>
            The name and bio are shown on every article by {user.name}, on the author page and on the Team page.
            Use the real name of the person (or a desk name), and a short bio: what they cover and their experience.
          </p>

          <label className={styles.label} htmlFor="profile-name">Name</label>
          <input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} className={styles.input} disabled={saving} maxLength={60} />

          <label className={styles.label} htmlFor="profile-bio">Bio ({bio.length}/600)</label>
          <textarea id="profile-bio" value={bio} onChange={(e) => setBio(e.target.value)} className={styles.input} rows={5} disabled={saving} maxLength={600} />

          <div className={styles.dialogActions}>
            <button type="button" onClick={onClose} className={styles.cancelBtn} disabled={saving}>Cancel</button>
            <button type="submit" className={styles.submitBtn} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function MoveArticlesDialog({ user, count, targets, onMoved, onClose }: {
  user: User
  count: number
  targets: User[]
  onMoved: (toId: string, n: number) => void
  onClose: () => void
}) {
  const [toId, setToId] = useState(targets[0]?.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<number | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!toId) return
    setError(null)
    setSaving(true)
    try {
      const res = await fetch(`/api/users/${user.id}/move-articles`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toUserId: toId }),
      })
      const json = await res.json()
      if (!res.ok) { setError(json.error || 'Failed to move articles'); return }
      onMoved(toId, json.moved)
      setDone(json.moved)
    } catch {
      setError('Failed to move articles')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        {done !== null ? (
          <>
            <h2 className={styles.dialogTitle}>Articles moved</h2>
            <p className={styles.dialogNote}>{done} articles now show their new author. Pages refresh within a few minutes.</p>
            <div className={styles.dialogActions}>
              <button type="button" onClick={onClose} className={styles.submitBtn}>Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2 className={styles.dialogTitle}>Move articles</h2>
            <p className={styles.dialogNote}>
              Moves all {count} articles of <strong>{user.name}</strong> to another author. Dates and text stay the same.
              Pick the person who really wrote or published them.
            </p>
            {targets.length === 0 ? (
              <p className={styles.error}>There is no other active owner or admin account to move them to.</p>
            ) : (
              <>
                <label className={styles.label} htmlFor="move-to">New author</label>
                <select id="move-to" value={toId} onChange={(e) => setToId(e.target.value)} className={styles.input} disabled={saving}>
                  {targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.email})</option>)}
                </select>
              </>
            )}
            {error && <p className={styles.error}>{error}</p>}
            <div className={styles.dialogActions}>
              <button type="button" onClick={onClose} className={styles.cancelBtn} disabled={saving}>Cancel</button>
              <button type="submit" className={styles.submitBtn} disabled={saving || !toId}>{saving ? 'Moving…' : 'Move articles'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
