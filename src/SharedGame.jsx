import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { siteConfig } from './siteData'

const gameIdMaxLength = 200

export function getSharedGameId() {
  const gameId = new URLSearchParams(window.location.search).get('game')?.trim().toLowerCase() || ''
  return gameId && gameId.length <= gameIdMaxLength ? gameId : null
}

export function getBreezeGameUrl(gameId) {
  return `Breeze-Client://game/${encodeURIComponent(gameId)}`
}

// Catalogue covers are often github.com "blob" pages; an <img> needs the raw file.
function toRawImageUrl(url) {
  return (url || '').replace(
    /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//,
    'https://raw.githubusercontent.com/$1/',
  )
}

async function fetchCatalogue(url, key, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Catalogue request failed (${response.status})`)
  }
  const items = (await response.json())?.[key]
  return Array.isArray(items) ? items : []
}

// Null until found. An unknown id or a failed request leaves the generic message in place.
function useSharedGame(gameId) {
  const [game, setGame] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    Promise.allSettled([
      fetchCatalogue(siteConfig.gamesCatalogueUrl, 'games', controller.signal),
      fetchCatalogue(siteConfig.appsCatalogueUrl, 'apps', controller.signal),
    ]).then((results) => {
      if (controller.signal.aborted) {
        return
      }
      const items = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
      setGame(items.find((item) => String(item.id).toLowerCase() === gameId) ?? null)
    })

    return () => controller.abort()
  }, [gameId])

  return game
}

export function SharedGameCard({ gameId }) {
  const game = useSharedGame(gameId)
  const [coverFailed, setCoverFailed] = useState(false)
  const coverUrl = toRawImageUrl(game?.imageUrl)

  return (
    <section className="shared-game" aria-labelledby="shared-game-title">
      {coverUrl && !coverFailed ? (
        <img
          className="shared-game-cover"
          src={coverUrl}
          alt=""
          onError={() => setCoverFailed(true)}
        />
      ) : null}
      <div className="shared-game-body">
        <h2 id="shared-game-title">
          {game ? `Get Breeze to view ${game.name}` : 'Get Breeze to view this game'}
        </h2>
        <p>Download and install Breeze Client, then come back here and choose Open in Breeze.</p>
        <a className="small-download" href={getBreezeGameUrl(gameId)}>
          <ExternalLink size={16} />
          Open in Breeze
        </a>
      </div>
    </section>
  )
}
