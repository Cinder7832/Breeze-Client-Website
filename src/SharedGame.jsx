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

async function findInCatalogue(gameId, url, key, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Catalogue request failed (${response.status})`)
  }
  const items = (await response.json())?.[key] ?? []
  const game = items.find((item) => String(item.id).toLowerCase() === gameId)
  if (!game) {
    throw new Error(`${gameId} is not in ${key}`)
  }
  return game
}

async function loadCover(url) {
  if (!url) {
    return ''
  }
  const image = new Image()
  image.src = url
  try {
    await image.decode()
    return url
  } catch {
    return ''
  }
}

// How long the page holds its fade-in for the game's name and cover.
const sharedGameWaitMs = 2000

// `ready` turns true once the card can be shown complete, so it never fills in or resizes
// during the fade-in. An unknown id, a failed request or a slow one shows the generic card.
export function useSharedGame(gameId) {
  const [state, setState] = useState({ ready: !gameId, name: '', coverUrl: '' })

  useEffect(() => {
    if (!gameId) {
      return undefined
    }

    const controller = new AbortController()
    let settled = false
    const settle = (name = '', coverUrl = '') => {
      if (!settled && !controller.signal.aborted) {
        settled = true
        setState({ ready: true, name, coverUrl })
      }
    }

    let foundName = ''
    const waitTimer = window.setTimeout(() => settle(foundName), sharedGameWaitMs)

    Promise.any([
      findInCatalogue(gameId, siteConfig.gamesCatalogueUrl, 'games', controller.signal),
      findInCatalogue(gameId, siteConfig.appsCatalogueUrl, 'apps', controller.signal),
    ])
      .then(async (game) => {
        foundName = game.name
        settle(game.name, await loadCover(toRawImageUrl(game.imageUrl)))
      })
      .catch(() => settle())

    return () => {
      window.clearTimeout(waitTimer)
      controller.abort()
    }
  }, [gameId])

  return state
}

export function SharedGameCard({ gameId, name, coverUrl }) {
  return (
    <section className="shared-game" aria-labelledby="shared-game-title">
      {coverUrl ? <img className="shared-game-cover" src={coverUrl} alt="" /> : null}
      <div className="shared-game-body">
        <h2 id="shared-game-title">{name || 'Shared game'}</h2>
        <p>You need Breeze to view this.</p>
        <a className="small-download" href={getBreezeGameUrl(gameId)}>
          <ExternalLink size={16} />
          Open in Breeze
        </a>
      </div>
    </section>
  )
}
