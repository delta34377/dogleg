import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { growthService } from '../services/growthService'
import { NEWSLETTER_LABEL } from '../utils/constants'
import { trackUsernameSet } from '../utils/signupFunnel'

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/

function UsernameSetup() {
  const { user, profile, updateProfile, loadProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // Google sign-ups never saw the sign-up form's newsletter box: ask here.
  // (Email sign-ups ticked it there already; don't ask them twice.)
  const askNewsletter = user?.user_metadata?.wants_newsletter === undefined
  const [wantsNewsletter, setWantsNewsletter] = useState(false)

  // Pre-fill with a suggestion based on their name or email
  const suggestedUsername = profile?.full_name
    ?.toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20) || 
    user?.email?.split('@')[0]?.replace(/[^a-z0-9_]/gi, '').toLowerCase().slice(0, 20) || 
    ''

  // Start with the suggestion already typed in (if it's a valid username), so
  // "Let's Go!" works straight away. This screen only appears once the profile
  // has loaded, so the suggestion is ready on first render.
  const [username, setUsername] = useState(() =>
    USERNAME_PATTERN.test(suggestedUsername) ? suggestedUsername : ''
  )

  // Signed in with the wrong Google account? Let them out without a username
  const handleSignOut = async () => {
    const { error: signOutError } = await signOut()
    if (signOutError) {
      setError("Couldn't sign out. Check your connection and try again.")
      return
    }
    navigate('/', { replace: true })
  }

  // The newsletter "yes" ticked here. It is also kept on the account itself
  // (where the email sign-up form's box goes), because set_newsletter_opt_in
  // may not be in the database yet (the app ships before
  // social_growth.sql) or may fail: claim_signup_newsletter and that file's
  // backfill read the account's wants_newsletter, so the "yes" is still
  // recorded later. (Not profiles.wants_newsletter: other users can read
  // profile rows.) A later "off" on the Profile page still wins.
  const saveNewsletterYes = async () => {
    try {
      const { error: accountError } = await supabase.auth.updateUser({ data: { wants_newsletter: true } })
      if (accountError) console.error('Could not keep the newsletter choice on the account:', accountError)
    } catch (err) {
      console.error('Could not keep the newsletter choice on the account:', err)
    }
    // (logs real failures itself; "not installed yet" is covered above)
    await growthService.setNewsletterOptIn(true, 'signup')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    
    const cleanUsername = username.toLowerCase().replace(/\s/g, '')
    
    // Validate username format
    if (!USERNAME_PATTERN.test(cleanUsername)) {
      setError('Username must be 3-20 characters (letters, numbers, underscores only)')
      return
    }

    setLoading(true)

    try {
      // Check if username is already taken
      const { data: existing, error: checkError } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', cleanUsername)
        .maybeSingle()

      if (checkError) {
        throw checkError
      }

      if (existing) {
        setError('This username is already taken. Please choose another.')
        setLoading(false)
        return
      }

      // Update the profile with the new username
      const { error: updateError } = await updateProfile({ 
        username: cleanUsername 
      })

      if (updateError) {
        throw updateError
      }

      // The sign-up funnel's username_set (utils/signupFunnel.js): the
      // username is saved. Once per account, with the sign-in method only
      // ('google'); an email sign-up chose its username in the sign-up form
      // and never sends it.
      trackUsernameSet(user)

      // Best effort: a failure here must not block choosing a username
      if (askNewsletter && wantsNewsletter) {
        await saveNewsletterYes()
      }

      // Reload the profile to get the updated data
      await loadProfile(user.id)
      
      // The parent component will automatically re-render since profile now has username

    } catch (err) {
      console.error('Error setting username:', err)
      // Postgres error codes: 23505 = someone else took the name a moment
      // ago; 23514 = the database's own format check rejected it
      if (err?.code === '23505') {
        setError('This username is already taken. Please choose another.')
      } else if (err?.code === '23514') {
        setError('Username must be 3-20 characters (letters, numbers, underscores only)')
      } else {
        setError('Failed to set username. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-green-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8">
        {/* Logo */}
        <div className="text-center mb-6">
          <div className="flex justify-center mb-4">
            <img src="/logo-full.png" alt="Dogleg.io" className="h-16 sm:h-20 object-contain" />
          </div>
          
          <h2 className="text-xl font-bold text-gray-800 mb-2">
            Welcome to Dogleg! 🎉
          </h2>
          <p className="text-gray-600">
            One last step - choose a username for your profile
          </p>
        </div>

        {/* Welcome message with user info */}
        {profile?.full_name && (
          <div className="bg-green-50 rounded-lg p-4 mb-6 flex items-center gap-3">
            {profile?.avatar_url ? (
              <img 
                src={profile.avatar_url} 
                alt="Profile" 
                className="w-12 h-12 rounded-full object-cover"
              />
            ) : (
              <div className="w-12 h-12 bg-green-200 rounded-full flex items-center justify-center">
                <span className="text-green-700 font-semibold text-lg">
                  {profile.full_name?.[0]?.toUpperCase()}
                </span>
              </div>
            )}
            <div>
              <p className="font-medium text-gray-800">{profile.full_name}</p>
              <p className="text-sm text-gray-600">{user?.email}</p>
            </div>
          </div>
        )}

        {/* Error message */}
        {error && (
          <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* Username form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Username
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">@</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                className="w-full pl-8 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder={suggestedUsername || 'johndoe'}
                autoComplete="username"
                required
                disabled={loading}
                maxLength={20}
                pattern="[a-z0-9_]{3,20}"
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">
              3-20 characters. Letters, numbers, and underscores only.
            </p>
          </div>

          {askNewsletter && (
            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                id="username-newsletter-checkbox"
                checked={wantsNewsletter}
                onChange={(e) => setWantsNewsletter(e.target.checked)}
                className="mt-1 h-4 w-4 text-green-600 rounded border-gray-300 focus:ring-green-500"
                disabled={loading}
              />
              <label htmlFor="username-newsletter-checkbox" className="text-sm text-gray-600">
                {NEWSLETTER_LABEL}
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || username.length < 3}
            className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Setting up...
              </span>
            ) : (
              "Let's Go! ⛳"
            )}
          </button>
        </form>

        <p className="text-xs text-gray-500 text-center mt-4">
          Your username is how other golfers will find and follow you.
        </p>

        <p className="text-sm text-gray-600 text-center mt-4">
          Not you?{' '}
          <button
            type="button"
            onClick={handleSignOut}
            className="font-semibold text-green-600 hover:text-green-700"
            disabled={loading}
          >
            Sign out
          </button>
        </p>
      </div>
    </div>
  )
}

export default UsernameSetup