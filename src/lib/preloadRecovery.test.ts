import { describe, expect, it, vi } from 'vitest'
import { installPreloadRecovery } from './preloadRecovery'

function fakeWindow() {
  const store = new Map<string, string>()
  const listeners = new Map<string, () => void>()
  const win = {
    reload: vi.fn(),
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    timers: [] as (() => void)[],
    fire() {
      listeners.get('vite:preloadError')?.()
    },
    install() {
      installPreloadRecovery({
        addEventListener: (type, listener) => void listeners.set(type, listener),
        location: { reload: win.reload },
        sessionStorage: win.storage,
        setTimeout: (handler) => {
          win.timers.push(handler)
          return 0
        },
      })
    },
  }
  return win
}

describe('installPreloadRecovery', () => {
  it('reloads once when a lazy chunk fails to load', () => {
    const win = fakeWindow()
    win.install()
    win.fire()
    expect(win.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload a second time — a broken deploy must not loop', () => {
    const win = fakeWindow()
    win.install()
    win.fire()
    win.fire()
    expect(win.reload).toHaveBeenCalledTimes(1)
  })

  it('clears the guard after a healthy boot so a later deploy can heal too', () => {
    const win = fakeWindow()
    win.install()
    win.fire()
    expect(win.reload).toHaveBeenCalledTimes(1)
    win.timers.forEach((t) => t())
    win.fire()
    expect(win.reload).toHaveBeenCalledTimes(2)
  })
})
