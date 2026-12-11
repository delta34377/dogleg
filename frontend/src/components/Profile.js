import { lazy, useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AvatarUpload from '../components/AvatarUpload'
import InviteButton from './InviteButton'
import NewsletterToggle from './NewsletterToggle'
import OptionalChunk from './OptionalChunk'
import ReferralBadge from './ReferralBadge'
import CardRing from './CardRing'
import CardBook, { CardTitle, LastWeekChip } from './CardBook'
import { recapYearFor } from '../services/recapService'
import { supabase } from '../services/supabase'
import { followService } from '../services/followService'
import { cardService } from '../services/cardService'
import { formatHandicap, parseHandicapInput } from '../utils/handicap'
import { lastWeekChipText, titlePillText } from '../utils/weeklyCard'
import { trackEvent } from '../utils/track'

// Profile -> Notifications is downloaded only when this page shows it (no
// other page needs it)
const NotificationSettings = lazy(() => import('./NotificationSettings'))

// Longest allowed text for each editable field (keeps the profile header
// layout intact and the database tidy)
const MAX_LENGTHS = {
  full_name: 50,
  location: 60,
  bio: 280,
}

// What the edit form shows for a stored profile. `??` (not `||`) so a
// scratch handicap of 0 still shows as "0" instead of an empty box.
const formFromProfile = (profile) => ({
  full_name: profile?.full_name ?? '',
  bio: profile?.bio ?? '',
  handicap: formatHandicap(profile?.handicap),
  location: profile?.location ?? '',
})

function Profile() {
  const { user, profile, profileLoading, loadProfile, updateProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const [roundsCount, setRoundsCount] = useState(0)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  // { type: 'success' | 'error', text }
  const [message, setMessage] = useState(null)
  const [formData, setFormData] = useState(() => formFromProfile(profile))

  const [followCounts, setFollowCounts] = useState({
  followers: 0,
  following: 0
})
  // Your Card Book from the weekly card (null until read, and whenever the
  // feature isn't installed, is switched off or the read fails: then the
  // ring, the chips and the book simply don't show)
  const [cardBook, setCardBook] = useState(null)

  useEffect(() => {
    if (profile) {
      setFormData(formFromProfile(profile))
    }
  }, [profile])

  // Get actual follow counts from follows table
  useEffect(() => {
    const getFollowCounts = async () => {
      if (!user) return

      const counts = await followService.getFollowCounts(user.id)
      setFollowCounts({
        followers: counts.followers,
        following: counts.following
      })
    }

    getFollowCounts()
  }, [user])

  // Get actual rounds count from database
  useEffect(() => {
    const getRoundsCount = async () => {
      if (!user) return

      const { count } = await supabase
        .from('rounds')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)

      setRoundsCount(count || 0)
    }

    getRoundsCount()
  }, [user])

  // Your own Card Book (get_card_book with no id). Reading it also settles
  // any of your finished weeks that haven't been scored yet.
  const userId = user?.id || null
  useEffect(() => {
    setCardBook(null)
    if (!userId) return undefined
    let cancelled = false
    Promise.resolve(cardService.getCardBook()).then((reply) => {
      if (!cancelled && reply && !reply.error) setCardBook(reply.data || null)
    }, () => {})
    return () => { cancelled = true }
  }, [userId])

  // Add null check after useEffect
  if (!user) {
    return (
      <div className="max-w-4xl mx-auto p-4">
        <div className="bg-white rounded-lg shadow p-6">
          <p>Please log in to view your profile</p>
        </div>
      </div>
    )
  }

  // The profile row may still be loading, or may have failed to load (e.g.
  // bad signal on the course). Never render the page without it.
  if (!profile) {
    return (
      <div className="max-w-4xl mx-auto p-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8 text-center">
          {profileLoading ? (
            <p className="text-gray-600">Loading your profile...</p>
          ) : (
            <>
              <p className="text-gray-700 mb-4">We couldn't load your profile. Check your connection.</p>
              <button
                onClick={() => loadProfile(user.id)}
                className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium"
              >
                Try again
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  const showMessage = (type, text, autoHide = false) => {
    setMessage({ type, text })
    if (autoHide) setTimeout(() => setMessage(null), 3000)
  }

  const handleSave = async () => {
    setMessage(null)

    // Check everything before sending anything
    const { value: handicap, error: handicapError } = parseHandicapInput(formData.handicap)
    if (handicapError) {
      showMessage('error', handicapError)
      return
    }
    const fullName = formData.full_name.trim()
    const location = formData.location.trim()
    const bio = formData.bio.trim()
    if (fullName.length > MAX_LENGTHS.full_name) {
      showMessage('error', `Full name can be at most ${MAX_LENGTHS.full_name} characters.`)
      return
    }
    if (location.length > MAX_LENGTHS.location) {
      showMessage('error', `Location can be at most ${MAX_LENGTHS.location} characters.`)
      return
    }
    if (bio.length > MAX_LENGTHS.bio) {
      showMessage('error', `Bio can be at most ${MAX_LENGTHS.bio} characters.`)
      return
    }

    setLoading(true)
    const updates = { full_name: fullName, bio, handicap, location }
    let { error } = await updateProfile(updates)
    let successText = 'Profile updated successfully!'

    // If the database stores the handicap as a whole number, Postgres rejects
    // a decimal like 12.4 with error 22P02. Save it rounded instead of failing.
    if (error?.code === '22P02' && handicap !== null && !Number.isInteger(handicap)) {
      const rounded = Math.round(handicap)
      ;({ error } = await updateProfile({ ...updates, handicap: rounded === 0 ? 0 : rounded }))
      successText = `Profile updated. Your handicap was saved as ${formatHandicap(rounded)} (whole numbers only for now).`
    }

    if (error) {
      // 23514 = a database CHECK rule (allowed range / length) said no
      showMessage('error', error.code === '23514'
        ? 'Some details are outside the allowed range. Handicaps go from +10 to 54; keep the text fields short.'
        : (error.message || 'Could not save your profile. Please try again.'))
    } else {
      showMessage('success', successText, true)
      setEditing(false)
    }
    setLoading(false)
  }

  // Handle successful avatar upload
  const handleAvatarUpload = (newAvatarUrl) => {
    showMessage('success', 'Profile picture updated successfully!', true)
  }

  const handleSignOut = async () => {
    const { error } = await signOut()
    if (error) {
      showMessage('error', "Couldn't sign out. Check your connection and try again.")
      return
    }
    navigate('/', { replace: true })
  }

  const stats = [
    { label: 'Rounds', value: roundsCount }, // if you implemented my earlier fix
    { label: 'Followers', value: followCounts.followers },
    { label: 'Following', value: followCounts.following }
  ]

  const manualHandicap = formatHandicap(profile.handicap)
  const handicapIndex = formatHandicap(profile.handicap_index)
  // "−4 last week" and "Regular · 2026" under your name, when earned
  const hasCardBadges = !!(lastWeekChipText(cardBook?.last_week) || titlePillText(cardBook?.title, cardBook?.season))

  return (
    <div className="max-w-4xl mx-auto p-2 sm:p-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {/* Header with avatar — neutral chrome, dark ink */}
        <div className="px-6 py-6 border-b border-gray-100">
          <div className="flex items-center gap-4">
            {/* The weekly card's ring: red after a week in the red, gold
                after Lights out (nothing otherwise) */}
            <CardRing flair={cardBook?.last_week} showTitle={false}>
              <AvatarUpload
                size="lg"
                editable={true}  // Always editable on profile page
                profile={profile}
                onUploadComplete={handleAvatarUpload}
                className=""
              />
            </CardRing>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-gray-900 break-words">
                {profile.full_name || profile.username || 'Golfer'}
              </h1>
              {profile.username && (
                <p className="text-gray-600">@{profile.username}</p>
              )}
              {hasCardBadges && (
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <LastWeekChip book={cardBook} />
                  <CardTitle book={cardBook} />
                </div>
              )}
              {profile.location && (
                <p className="text-gray-500 flex items-center gap-1 mt-1 min-w-0">
                  <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <span className="truncate">{profile.location}</span>
                </p>
              )}
            </div>
          </div>

          {/* Share your invite link (www.dogleg.io/join/<username>?ch=profile).
              invite_share says it was shared or copied from here (method:
              'share' or 'copy'), like the other Invite buttons */}
          <InviteButton
            className="mt-4 sm:max-w-xs"
            channel="profile"
            onShared={(method) => trackEvent('invite_share', { from: 'profile', method })}
          />
          <ReferralBadge own className="mt-2" />
          {/* The year-in-review story; the Feed only has a banner for it in Dec-Jan */}
          <Link to="/recap" className="inline-block mt-2 text-sm font-medium text-green-700 hover:underline">
            🎉 Your {recapYearFor()} on Dogleg
          </Link>
          {/* Your Card Book: signed weekly cards, bag tags, titles. Not drawn
              until there's something in it. The Feed strip's "Your Card
              Book →" lands here (/profile#card-book). */}
          <CardBook own book={cardBook} />
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 border-b border-gray-200">
          {stats.map((stat, index) => (
            <div key={index} className="p-4 text-center border-r last:border-r-0 border-gray-200">
              <div className="text-2xl font-bold text-gray-900 tabular-nums">{stat.value}</div>
              <div className="text-sm text-gray-600">{stat.label}</div>
            </div>
          ))}
        </div>

        {/* Profile content */}
        <div className="p-6">
          {message && (
            <div className={`mb-4 p-3 rounded-lg text-sm ${
              message.type === 'success'
                ? 'bg-green-50 text-green-700 border border-green-200'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`} role={message.type === 'error' ? 'alert' : 'status'}>
              {message.text}
            </div>
          )}

          {!editing ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-gray-600">Email</p>
                  <p className="font-medium break-all">{user.email}</p>
                </div>

                {user.phone && (
                  <div>
                    <p className="text-sm text-gray-600">Phone</p>
                    <p className="font-medium">{user.phone}</p>
                  </div>
                )}

                {profile.username && (
                  <div>
                    <p className="text-sm text-gray-600">Username</p>
                    <p className="font-medium">@{profile.username}</p>
                  </div>
                )}

                {/* The auto-calculated index is what the app uses once it exists */}
                {handicapIndex && (
                  <div>
                    <p className="text-sm text-gray-600">Handicap index (auto)</p>
                    <p className="font-medium tabular-nums">{handicapIndex}</p>
                  </div>
                )}

                <div>
                  <p className="text-sm text-gray-600">Your handicap</p>
                  <p className="font-medium tabular-nums">{manualHandicap || 'Not set'}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-600">Member Since</p>
                  <p className="font-medium">
                    {profile.created_at
                      ? new Date(profile.created_at).toLocaleDateString()
                      : 'Recently joined'}
                  </p>
                </div>
              </div>

              {profile.bio && (
                <div>
                  <p className="text-sm text-gray-600 mb-1">About</p>
                  <p className="text-gray-800 break-words">{profile.bio}</p>
                </div>
              )}

              <div className="flex gap-3 pt-4">
                <button
                  onClick={() => { setMessage(null); setEditing(true) }}
                  className="flex-1 sm:flex-initial px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium"
                >
                  Edit Profile
                </button>

                <button
                  onClick={handleSignOut}
                  className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 font-medium"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={formData.full_name}
                    onChange={(e) => setFormData({...formData, full_name: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder="John Doe"
                    maxLength={MAX_LENGTHS.full_name}
                    autoComplete="name"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Your handicap
                  </label>
                  {/* A text box (not type="number") so a plus handicap like
                      "+2.4" can be typed; phones still show a number pad */}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={formData.handicap}
                    onChange={(e) => setFormData({...formData, handicap: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder="e.g. 15 or 12.4"
                    maxLength={5}
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Used until your handicap index is calculated. Plus handicap? Type it with a + (e.g. +2.4).
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) => setFormData({...formData, location: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                    placeholder="New York, NY"
                    maxLength={MAX_LENGTHS.location}
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Bio
                </label>
                <textarea
                  value={formData.bio}
                  onChange={(e) => setFormData({...formData, bio: e.target.value.slice(0, MAX_LENGTHS.bio)})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  rows="3"
                  placeholder="Tell us about your golf journey..."
                  maxLength={MAX_LENGTHS.bio}
                />
                <p className="text-xs text-gray-500 mt-1">
                  {formData.bio.length}/{MAX_LENGTHS.bio} characters
                </p>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={handleSave}
                  disabled={loading}
                  className="flex-1 sm:flex-initial px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-400 font-medium"
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>

                <button
                  onClick={() => {
                    setEditing(false)
                    setMessage(null)
                    setFormData(formFromProfile(profile))
                  }}
                  disabled={loading}
                  className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 font-medium"
                >
                  Cancel
                </button>
              </div>
            </div>
           )}
        </div>

        <NewsletterToggle />

        <OptionalChunk>
          <NotificationSettings />
        </OptionalChunk>

        {/* Legal Links */}
        <div className="px-6 py-4 border-t border-gray-200 bg-gray-50">
          <div className="flex justify-center gap-4 text-sm text-gray-500">
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-gray-700 hover:underline">Terms of Service</a>
            <span>•</span>
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-gray-700 hover:underline">Privacy Policy</a>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Profile
