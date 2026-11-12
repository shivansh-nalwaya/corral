import type { CorralApi } from './api'

declare global {
  interface Window {
    corral: CorralApi
  }
}

export {}
