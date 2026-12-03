import { useState, useEffect, useId, useMemo, useRef } from 'react'
import ModalShell from './ModalShell'
import { useAuth } from '../context/AuthContext'
import { buildGroupChatText, emojiGrid } from '../utils/emojiScorecard'
import { isValidUsername } from '../utils/commentStarters'
import { buildRoundShareUrl, printedRoundLink } from '../utils/invite'
import { trackEvent } from '../utils/track'
import { canShareImageFile, imageFile, makeRoundShareImage, shareImageFileName } from '../utils/roundShareImage'
import InviteButton from './InviteButton'

const COPIED_MS = 2000
// How long the Share card's picture waits for the round's photo (the
// post-round screen's picture, RoundShareHero, waits 1.5 s, then once more
// with 6 s for a late photo; here nothing is in a hurry, so a slow
// connection still gets the photo on the picture)
const PHOTO_WAIT_MS = 20000

// The Share card for any round (the feed, a profile, My Rounds, a round's
// page, and the post-round screen's fallback): a preview of the round's
// picture (utils/roundShareImage.js draws it), Copy Link, Copy for group
// chat, Share Image and Invite friends.
//
// Share Image sends the picture and the round's link, and nothing else (no
// title, no sentence written for the golfer). Without file sharing (most
// computers), it downloads the picture. If the picture can't be drawn,
// "Preview unavailable" shows and Share Image is left out (the link buttons
// still work).

function ShareModal({ round, username, onClose }) {
  const { user, profile } = useAuth()
  const [isGenerating, setIsGenerating] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [generatedBlob, setGeneratedBlob] = useState(null)
  // "Copy for group chat": 'idle' | 'copied' | 'manual' (copy it from the box)
  const [chatCopy, setChatCopy] = useState('idle')
  const chatTimerRef = useRef(null)
  const mountedRef = useRef(false)
  const chatBoxId = useId()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(chatTimerRef.current)
    }
  }, [])
  
  // https://www.dogleg.io/rounds/<code>?via=<you>&ch=share: "via" is
  // whoever is sharing (maybe not the round's owner), so a friend who signs
  // up from the round's page follows them and the sign-up counts as theirs
  // (SingleRound.js). Signed out: the plain link.
  const shareUrl = buildRoundShareUrl(round, { via: profile?.username, channel: 'share' })
    || `https://www.dogleg.io/rounds/${round.short_code || round.id}`
  // The image prints the round's own short link (typed by hand, so no ?via)
  const printedLink = printedRoundLink(round)
  // Whose round is this? (signed-out visitors on a shared link: never theirs)
  const isOwn = !!user && !!round.user_id && round.user_id === user.id

  // The round as text with an emoji scorecard (utils/emojiScorecard.js).
  // Someone else's round names them, so it never reads as yours.
  const groupChatText = useMemo(() => buildGroupChatText({
    round,
    shareUrl,
    golfer: !isOwn && isValidUsername(username) ? username : null,
  }), [round, shareUrl, isOwn, username])

  // The picture, drawn once (utils/roundShareImage.js): the preview shows
  // the same PNG that Share Image sends. Its object URL is let go when the
  // card closes or the picture is drawn again.
  useEffect(() => {
    let cancelled = false
    let madeUrl = null
    setPreviewUrl(null)
    setGeneratedBlob(null)
    makeRoundShareImage(round, { username, printedLink, photoTimeoutMs: PHOTO_WAIT_MS }).then(({ blob, url }) => {
      madeUrl = url
      if (cancelled) {
        URL.revokeObjectURL(url)
        return
      }
      setPreviewUrl(url)
      setGeneratedBlob(blob)
    }, (e) => {
      if (cancelled) return
      console.error('Image generation failed:', e)
      setPreviewUrl('error')
    })
    return () => {
      cancelled = true
      if (madeUrl) URL.revokeObjectURL(madeUrl)
    }
  }, [round, username, printedLink])

  const handleCopyLink = async () => {
    let copied = false
    try {
      await navigator.clipboard.writeText(shareUrl)
      copied = true
    } catch (err) {
      const textArea = document.createElement('textarea')
      textArea.value = shareUrl
      document.body.appendChild(textArea)
      textArea.select()
      try {
        copied = document.execCommand('copy') === true
      } catch {
        copied = false
      }
      document.body.removeChild(textArea)
    }
    // Which button worked, never what was shared
    if (copied) trackEvent('round_share', { from: 'share_modal', method: 'copy_link' })
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 2000)
  }

  // Copy the group-chat text. If the browser won't let us (an in-app
  // browser, or permission denied), show it in a box to copy by hand.
  const handleCopyForChat = async () => {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard unavailable')
      }
      await navigator.clipboard.writeText(groupChatText)
      // Whether the squares were in it (nothing about the round or golfer)
      trackEvent('share_group_chat', { grid: emojiGrid(round).length > 0 })
      if (!mountedRef.current) return
      setChatCopy('copied')
      clearTimeout(chatTimerRef.current)
      chatTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setChatCopy(current => (current === 'copied' ? 'idle' : current))
      }, COPIED_MS)
    } catch {
      if (mountedRef.current) setChatCopy('manual')
    }
  }

  const handleShareImage = async () => {
    if (!generatedBlob) return

    setIsGenerating(true)

    try {
      const file = imageFile(generatedBlob, round)
      if (canShareImageFile(file)) {
        // The picture and the round's link: no title, no sentence
        await navigator.share({ files: [file], text: shareUrl })
        trackEvent('round_share', { from: 'share_modal', method: 'share_sheet' })
        onClose()
        return
      }

      const url = URL.createObjectURL(generatedBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = shareImageFileName(round)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      trackEvent('round_share', { from: 'share_modal', method: 'save_image' })
    } catch (error) {
      // Closing the phone's share sheet without picking an app rejects with
      // AbortError. That's the user changing their mind, not a failure.
      if (error?.name !== 'AbortError') {
        console.error('Share error:', error)
        alert('Failed to share image. Please try again.')
      }
    }

    if (mountedRef.current) setIsGenerating(false)
  }

  return (
    <ModalShell onClose={onClose}>
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b">
          <h2 className="text-lg font-bold">Share Round</h2>
          <button
            onClick={onClose}
            className="-m-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-600 text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        
        {/* Preview */}
        <div className="p-4">
          <div className="rounded-lg overflow-hidden shadow-lg mx-auto" style={{ maxWidth: '280px' }}>
            {previewUrl && previewUrl !== 'error' ? (
              <img src={previewUrl} alt="Preview" className="w-full h-auto" />
            ) : previewUrl === 'error' ? (
              <div className="bg-gray-200 aspect-[4/5] flex items-center justify-center p-4 text-center">
                <p className="text-gray-600 text-sm">Preview unavailable</p>
              </div>
            ) : (
              <div className="bg-gray-200 aspect-[4/5] flex flex-col items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600"></div>
                <p className="text-xs text-gray-500 mt-2">Generating preview...</p>
              </div>
            )}
          </div>
        </div>
        
        {/* Buttons */}
        <div className="p-4 space-y-3">
          <button
            onClick={handleCopyLink}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors"
          >
            {linkCopied ? (
              <>
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-green-600">Link Copied!</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                <span>Copy Link</span>
              </>
            )}
          </button>

          {/* Plain text with an emoji scorecard: pastes into any chat app */}
          <button
            type="button"
            onClick={handleCopyForChat}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors"
          >
            {chatCopy === 'copied' ? (
              <>
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-green-600" aria-live="polite">Copied</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">💬</span>
                <span aria-live="polite">Copy for group chat</span>
              </>
            )}
          </button>

          {chatCopy === 'manual' && (
            <div className="text-left">
              <label htmlFor={chatBoxId} className="block text-xs text-gray-500 mb-1">
                Copy this into your group chat
              </label>
              <textarea
                id={chatBoxId}
                readOnly
                rows={groupChatText.split('\n').length}
                value={groupChatText}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.target.select()}
                className="w-full px-3 py-2 text-sm text-gray-700 border border-gray-300 rounded-lg bg-gray-50 resize-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              />
            </div>
          )}
          
          {/* No picture could be drawn: no Share Image (it would do nothing),
              just the link buttons above */}
          {previewUrl !== 'error' && (
          <button
            onClick={handleShareImage}
            disabled={isGenerating || !generatedBlob}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium transition-colors disabled:bg-gray-400"
          >
            {isGenerating ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                <span>Sharing...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>Share Image</span>
              </>
            )}
          </button>
          )}

          {previewUrl !== 'error' && (
            <p className="text-xs text-center text-gray-500">
              {navigator.share ? 'Share directly to Instagram, Messages, and more' : 'Download image to share'}
            </p>
          )}

          {/* Bring them onto Dogleg too (renders nothing signed out) */}
          <InviteButton
            variant="secondary"
            className="pt-1"
            channel="share"
            onShared={() => trackEvent('invite_share', { from: 'share' })}
          />
        </div>
    </ModalShell>
  )
}

export default ShareModal