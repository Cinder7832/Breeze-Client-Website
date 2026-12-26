// GitHub's last answer about the releases, kept in the browser. GitHub refuses visitors who have used
// up their hourly requests, and the newest version's download count comes from nowhere else.
const storageKey = 'breeze-github-releases-v1'

// Only what the page reads: the full answer also carries every release's notes.
function slimRelease({ tag_name, published_at, assets }) {
  return {
    tag_name,
    published_at,
    assets: (assets ?? []).map(({ name, size, download_count }) => ({ name, size, download_count })),
  }
}

// { savedAt, releases }, or null when there is none to use.
export function readCachedReleases() {
  try {
    const cached = JSON.parse(window.localStorage.getItem(storageKey))
    return Array.isArray(cached?.releases) && Number.isFinite(cached.savedAt) ? cached : null
  } catch {
    return null
  }
}

export function cacheReleases(releases, isShown) {
  try {
    const kept = releases.filter((release) => isShown(release.tag_name)).map(slimRelease)
    window.localStorage.setItem(storageKey, JSON.stringify({ savedAt: Date.now(), releases: kept }))
  } catch {
    // Storage can be off or full; the page then asks GitHub every time.
  }
}
