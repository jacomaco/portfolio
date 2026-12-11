import { Component, type ReactNode } from 'react'

export default class SceneBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error(error)
  }

  render() {
    return this.state.failed ? this.props.fallback ?? null : this.props.children
  }
}
