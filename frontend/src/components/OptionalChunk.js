import { Component, Suspense } from 'react'

// A part of a page that is downloaded only when it is shown (React.lazy),
// so visitors who never open it (the landing pages, /handicap) don't
// download it. While it downloads, nothing shows in its place. If the
// download fails (no signal, or an app left open across a new version) or
// the part itself breaks, it quietly shows nothing and calls onFailed (a
// sheet then just closes): the rest of the page keeps working.

class OptionalChunk extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error('Could not show this part of the page:', error)
    this.props.onFailed?.()
  }

  render() {
    if (this.state.failed) return null
    return <Suspense fallback={null}>{this.props.children}</Suspense>
  }
}

export default OptionalChunk
