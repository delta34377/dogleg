// The small line that goes with every "Continue with Google" button: right
// under it on the sign-in screen (both forms), and under the buttons of the
// claim page's "Save your round" sheet.
//
// A golfer who signs up with email ticks a box that says they are at least
// 13 years old and agree to the Terms of Service and the Privacy Policy. A
// golfer who signs up with Google has no box to tick, so the same is said
// here, before they leave for Google. It is a plain line with the same two
// links as the tick box. There is nothing to tick and nothing is stored.
// The two links are underlined and a darker green: the line is small, and
// a phone has no pointer to show that the words can be tapped.
//
// One component, so the words cannot drift apart between the two places.
function GoogleTermsNote({ className = '' }) {
  return (
    <p className={`text-xs text-gray-600 text-center ${className}`}>
      By continuing with Google, you confirm you are at least 13 years old and agree to the{' '}
      <a href="/terms" target="_blank" className="text-green-700 underline">
        Terms of Service
      </a>
      {' '}and{' '}
      <a href="/privacy" target="_blank" className="text-green-700 underline">
        Privacy Policy
      </a>
      .
    </p>
  )
}

export default GoogleTermsNote
