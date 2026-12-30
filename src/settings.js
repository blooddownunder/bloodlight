// Some browsers allow IndexedDB but block localStorage reads or writes.
// Keep any unsaved preferences usable for the rest of this tab.
const unsaved = new Map()

export const settings = {
  get(key) {
    if (unsaved.has(key)) return unsaved.get(key)
    try { return localStorage.getItem(key) } catch { return null }
  },
  set(key, value) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
      unsaved.delete(key)
    } catch {
      unsaved.set(key, value)
    }
  },
}
