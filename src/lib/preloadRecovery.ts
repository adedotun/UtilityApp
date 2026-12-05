/**
 * Self-healing for stale app shells after a deploy.
 *
 * Every deploy renames the app's lazy chunks (their names carry a content
 * hash) and the old files stop being served. A browser still holding the
 * previous version — a long-open tab, or a service worker that has not
 * updated yet — asks for a chunk that no longer exists, and the dynamic
 * import fails with "Failed to fetch dynamically imported module". Vite
 * reports exactly that failure as a `vite:preloadError` event. Reloading
 * once loads the current version; the session flag keeps a genuinely
 * broken deploy from looping the reload, and is cleared shortly after a
 * healthy boot so a later deploy in the same session can heal again.
 */
const FLAG = 'filetweaks-preload-reloaded'

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

interface WindowLike {
  addEventListener(type: string, listener: () => void): void
  location: { reload(): void }
  sessionStorage: StorageLike
  setTimeout(handler: () => void, timeout: number): unknown
}

export function installPreloadRecovery(win: WindowLike = window as unknown as WindowLike): void {
  win.addEventListener('vite:preloadError', () => {
    if (win.sessionStorage.getItem(FLAG)) return
    win.sessionStorage.setItem(FLAG, '1')
    win.location.reload()
  })
  win.setTimeout(() => win.sessionStorage.removeItem(FLAG), 10_000)
}
