// Whether this visitor has already closed the "How to use this map" box once
// (see Help.jsx). Same rule as the language choice in i18n.js: localStorage
// can be blocked, and the map must work without it -- the box then simply
// opens on every visit.
const STORAGE_KEY = 'community-view-help-seen'

export function readHelpSeen() {
  try { return window.localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
}

export function saveHelpSeen() {
  try { window.localStorage.setItem(STORAGE_KEY, '1') } catch { /* not remembered, still works */ }
}
