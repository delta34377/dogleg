// AdminGrowth.js - /admin/growth: the newsletter list and the "Dogleg picks"
// new golfers are offered on the welcome screen.
// Server side: database/social_growth.sql (every call checks is_admin()).
import { useCallback, useEffect, useState } from 'react'
import { Mail, Star, Download } from 'lucide-react'
import { growthService, subscribersToCsv, unsubscribesToCsv } from '../../services/growthService'

const MISSING_SQL = 'The database is missing these functions. Run database/social_growth.sql in the Supabase SQL editor (see database/README.md).'

function downloadCsv(text, filename) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function NewsletterCard() {
  const [rows, setRows] = useState([])
  // Golfers who switched it off in the app (or were banned): the email tool
  // must be told, because a fresh import never removes anyone
  const [optOuts, setOptOuts] = useState([])
  const [optOutsError, setOptOutsError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const [subscribers, unsubscribes] = await Promise.all([
      growthService.getNewsletterSubscribers(),
      growthService.getNewsletterUnsubscribes(),
    ])
    const loadError = subscribers.error
    setRows(subscribers.data)
    setError(loadError ? (loadError.missing ? MISSING_SQL : `Couldn't load the list: ${loadError.message}`) : '')
    setOptOuts(unsubscribes.data)
    setOptOutsError(unsubscribes.error
      ? (unsubscribes.error.missing
          ? 'The opt-out list needs the latest database/social_growth.sql. Run it again before your next send.'
          : `Couldn't load the opt-outs: ${unsubscribes.error.message}`)
      : '')
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const confirmed = rows.filter((r) => r.email_confirmed !== false)
  const today = new Date().toISOString().slice(0, 10)

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <div className="flex items-center gap-2 mb-1">
        <Mail className="w-5 h-5 text-green-700" />
        <h2 className="text-lg font-semibold text-gray-900">Newsletter subscribers</h2>
      </div>
      <p className="text-sm text-gray-600 mb-2">
        Golfers who said yes at sign-up, on the welcome screen or on their Profile page. Import the CSV into
        your email tool (Buttondown, Beehiiv, Mailchimp...). It handles the unsubscribe link every
        newsletter must have.
      </p>
      <p className="text-sm text-gray-600 mb-4">
        <strong>Before each send:</strong> 1) upload the opt-outs CSV to your email tool as unsubscribes
        (Mailchimp: import it with the status "Unsubscribed" and tick "Update any existing contacts"; Buttondown
        and Beehiiv: use their bulk unsubscribe), so golfers
        who switched it off in the app stop getting it; 2) then import the fresh subscriber list. Importing a new
        list on its own does not remove anyone.
      </p>

      {loading ? (
        <p className="text-gray-500">Loading...</p>
      ) : error ? (
        <p className="text-red-700 text-sm" role="alert">{error}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-6 mb-4">
            <div>
              <div className="text-3xl font-bold text-gray-900 tabular-nums">{rows.length}</div>
              <div className="text-sm text-gray-600">subscribed</div>
            </div>
            {confirmed.length !== rows.length && (
              <div>
                <div className="text-3xl font-bold text-gray-900 tabular-nums">{confirmed.length}</div>
                <div className="text-sm text-gray-600">with a confirmed email</div>
              </div>
            )}
            {!optOutsError && (
              <div>
                <div className="text-3xl font-bold text-gray-900 tabular-nums">{optOuts.length}</div>
                <div className="text-sm text-gray-600">to unsubscribe (switched it off in the app, or banned)</div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => downloadCsv(subscribersToCsv(confirmed), `dogleg-newsletter-${today}.csv`)}
              disabled={confirmed.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-400"
            >
              <Download className="w-4 h-4" /> Download CSV
            </button>
            <button
              type="button"
              onClick={() => downloadCsv(unsubscribesToCsv(optOuts), `dogleg-newsletter-opt-outs-${today}.csv`)}
              disabled={!!optOutsError || optOuts.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 disabled:text-gray-400 disabled:bg-gray-50"
            >
              <Download className="w-4 h-4" /> Download opt-outs CSV
            </button>
            <button type="button" onClick={load} className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50">
              Refresh
            </button>
          </div>
          {optOutsError && (
            <p className="text-amber-700 text-sm mt-3" role="alert">{optOutsError}</p>
          )}
          {rows.length > 0 && (
            <div className="mt-4 max-h-64 overflow-y-auto border border-gray-100 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-600 text-left">
                  <tr><th className="px-3 py-2">Email</th><th className="px-3 py-2">Username</th><th className="px-3 py-2">Since</th><th className="px-3 py-2">From</th></tr>
                </thead>
                <tbody>
                  {rows.slice(0, 200).map((r) => (
                    <tr key={r.email} className="border-t border-gray-100">
                      <td className="px-3 py-1.5 break-all">{r.email}{r.email_confirmed === false ? ' (unconfirmed)' : ''}</td>
                      <td className="px-3 py-1.5">{r.username ? `@${r.username}` : ''}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{r.subscribed_at ? new Date(r.subscribed_at).toLocaleDateString() : ''}</td>
                      <td className="px-3 py-1.5">{r.source || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function FeaturedGolfersCard() {
  const [featured, setFeatured] = useState([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    let cancelled = false
    growthService.getOnboardingSettings().then(({ data, error }) => {
      if (cancelled) return
      setFeatured(data.featured)
      setText(data.featured.map((g) => `@${g.username}`).join('\n'))
      if (error) setMessage({ type: 'error', text: error.missing ? MISSING_SQL : error.message })
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  const save = async () => {
    setSaving(true)
    setMessage(null)
    const names = text.split(/[\s,]+/).filter(Boolean)
    const { data, error } = await growthService.setFeaturedGolfers(names)
    setSaving(false)
    if (error || !data) {
      setMessage({ type: 'error', text: error?.missing ? MISSING_SQL : `Couldn't save: ${error?.message || 'unknown error'}` })
      return
    }
    setFeatured(data.featured)
    setText(data.featured.map((g) => `@${g.username}`).join('\n'))
    setMessage(data.notFound.length > 0
      ? { type: 'error', text: `Saved. Not found (check the spelling): ${data.notFound.map((n) => `@${n}`).join(', ')}` }
      : { type: 'success', text: 'Saved.' })
  }

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <div className="flex items-center gap-2 mb-1">
        <Star className="w-5 h-5 text-amber-600" />
        <h2 className="text-lg font-semibold text-gray-900">Dogleg picks</h2>
      </div>
      <p className="text-sm text-gray-600 mb-4">
        Golfers every new account is offered first on the welcome screen (already ticked), marked "Dogleg pick".
        Pick people who post often, with photos and friendly comments: they make a new golfer's feed feel alive.
        One username per line, best first, up to 20.
      </p>
      {loading ? (
        <p className="text-gray-500">Loading...</p>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-green-500 focus:border-transparent"
            placeholder={'@your_username\n@a_regular_poster'}
            aria-label="Dogleg picks, one username per line"
          />
          {featured.some((g) => g.is_banned) && (
            <p className="text-xs text-amber-700 mt-1">Banned golfers in this list are skipped.</p>
          )}
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-400"
            >
              {saving ? 'Saving...' : 'Save picks'}
            </button>
            {message && (
              <p className={`text-sm ${message.type === 'error' ? 'text-red-700' : 'text-green-700'}`} role="status">
                {message.text}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function AdminGrowth() {
  return (
    <div className="space-y-6">
      <NewsletterCard />
      <FeaturedGolfersCard />
    </div>
  )
}

export default AdminGrowth
