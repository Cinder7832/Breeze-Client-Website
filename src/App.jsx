import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Calendar,
  ChevronDown,
  CircleAlert,
  Download,
  History,
  Search,
  Snowflake,
  X,
} from 'lucide-react'
import { fetchChangelog } from './changelog'
import { SharedGameCard, getBreezeGameUrl, getSharedGameId, useSharedGame } from './SharedGame'
import { captureListMotion } from './listFilterMotion'
import { breezeSixLaunchAt, siteConfig, versions } from './siteData'
import { getReleaseDownloadUrl, supabase } from './supabase'

const assetBaseUrl = import.meta.env.BASE_URL

function scrollToSection(sectionId) {
  document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// GitHub allows 60 unauthenticated API requests an hour per visitor; a refresh costs one or two.
const releaseRefreshIntervalMs = 5 * 60_000
const githubReleasesPageLimit = 5

function formatReleaseDate(date) {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    year: 'numeric',
  }).format(new Date(date))
}

// Every real download of an installer ends at its GitHub release asset: the website's button
// (through the download-release redirect), the client's own updater and direct links. So the
// installer's GitHub count is the true total; .blockmap and latest.yml files are update metadata.
function installerDownloadCount(release) {
  const installers = (release?.assets ?? []).filter((asset) => /\.exe$/i.test(asset.name))
  if (!installers.length) {
    return null
  }
  return installers.reduce((total, asset) => total + (asset.download_count ?? 0), 0)
}

// The repo also holds every game's releases, so the launcher's can be past the first page.
async function fetchAllGitHubReleases(signal) {
  const releases = []
  for (let page = 1; page <= githubReleasesPageLimit; page += 1) {
    const url = new URL(siteConfig.releasesApiUrl)
    url.searchParams.set('per_page', '100')
    url.searchParams.set('page', String(page))
    const response = await fetch(url, { signal })
    if (!response.ok) {
      throw new Error(`GitHub releases request failed (${response.status})`)
    }
    const batch = await response.json()
    releases.push(...batch)
    if (batch.length < 100) {
      break
    }
  }
  return releases
}

// Turns true the moment the countdown reaches 0, without a reload.
function useBreezeSixLaunched() {
  const [launched, setLaunched] = useState(() => Date.now() >= breezeSixLaunchAt)

  useEffect(() => {
    if (launched) {
      return undefined
    }
    const checkId = window.setInterval(() => setLaunched(Date.now() >= breezeSixLaunchAt), 1000)
    return () => window.clearInterval(checkId)
  }, [launched])

  return launched
}

// The full changelogs of the released versions that have one, by version.
function useFullChangelogs(launched) {
  const [changelogs, setChangelogs] = useState({})

  useEffect(() => {
    let cancelled = false
    versions
      .filter((version) => version.hasFullChangelog && (launched || !version.launchAt))
      .forEach(async ({ version }) => {
        const sections = await fetchChangelog(version)
        if (sections && !cancelled) {
          setChangelogs((current) => ({ ...current, [version]: sections }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [launched])

  return changelogs
}

function useLiveVersions() {
  const launched = useBreezeSixLaunched()
  const fullChangelogs = useFullChangelogs(launched)
  const [githubReleases, setGitHubReleases] = useState(null)
  const [fallbackCounts, setFallbackCounts] = useState({})

  const liveVersions = useMemo(() => {
    const releasesByTag = new Map((githubReleases ?? []).map((release) => [release.tag_name, release]))

    const releasedVersions = versions.filter((version) => launched || !version.launchAt)

    return releasedVersions.map((version, index) => {
      const release = releasesByTag.get(version.version)
      const githubCount = installerDownloadCount(release)
      return {
        ...version,
        sections: fullChangelogs[version.version] ?? version.sections,
        // Once Breeze 6 is out, every version before it is unsupported.
        label: launched && index > 0 ? 'Unsupported' : version.label,
        // A timed launch keeps its launch date: its GitHub release goes up a little earlier.
        date: release?.published_at && !version.launchAt ? formatReleaseDate(release.published_at) : version.date,
        // GitHub when it answered; the site's own click count only while it can't be reached.
        downloads: githubCount ?? fallbackCounts[version.version] ?? null,
        downloadUrl:
          version.downloadUrl && !version.directDownload
            ? getReleaseDownloadUrl(version.version)
            : version.downloadUrl,
      }
    })
  }, [fallbackCounts, fullChangelogs, githubReleases, launched])

  const loadFallbackCounts = useCallback(async () => {
    const { data, error } = await supabase.from('release_downloads').select('version, download_count')
    if (error || !data) {
      return
    }
    setFallbackCounts(Object.fromEntries(data.map((row) => [row.version, row.download_count])))
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let usedFallback = false

    const loadReleases = async () => {
      if (document.hidden) {
        return
      }
      try {
        setGitHubReleases(await fetchAllGitHubReleases(controller.signal))
      } catch (error) {
        // Keep the last good GitHub answer; without one, show the site's own counts.
        if (error.name !== 'AbortError' && !usedFallback) {
          usedFallback = true
          loadFallbackCounts()
        }
      }
    }

    loadReleases()
    const refreshId = window.setInterval(loadReleases, releaseRefreshIntervalMs)
    const onVisible = () => {
      if (!document.hidden) {
        loadReleases()
      }
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      controller.abort()
      window.clearInterval(refreshId)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loadFallbackCounts])

  return liveVersions
}

function BreezeLogo() {
  return (
    <img className="logo-mark" src={`${assetBaseUrl}logo.svg`} alt="" aria-hidden="true" />
  )
}

function AmbientBackground() {
  return (
    <div className="ambient-background" aria-hidden="true">
      <div className="ambient-background-base" />
    </div>
  )
}

function Reveal({ as: Component = 'div', children, className = '', delay = 0, ...props }) {
  const ref = useRef(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const node = ref.current

    if (!node) {
      return undefined
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true)
          observer.unobserve(entry.target)
        }
      },
      {
        rootMargin: '0px 0px -12% 0px',
        threshold: 0.12,
      },
    )

    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  return (
    <Component
      ref={ref}
      className={`reveal-on-scroll ${isVisible ? 'is-visible' : ''} ${className}`}
      style={{ '--reveal-delay': `${delay}ms` }}
      {...props}
    >
      {children}
    </Component>
  )
}

function GitHubLogo() {
  return (
    <svg
      className="github-mark"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M12 2C6.48 2 2 6.58 2 12.24c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49 0-.24-.01-1.04-.01-1.89-2.78.62-3.37-1.21-3.37-1.21-.45-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.36 1.12 2.93.86.09-.67.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0 1 12 6.98c.85 0 1.7.12 2.5.35 1.9-1.33 2.74-1.05 2.74-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.91 0 1.38-.01 2.49-.01 2.83 0 .27.18.59.69.49A10.18 10.18 0 0 0 22 12.24C22 6.58 17.52 2 12 2Z"
      />
    </svg>
  )
}

// One string of Christmas lights sagging across the header, drawn to scale at any width.
const lightColors = ['#f6b928', '#e8333c', '#f6b928', '#5ab4f0', '#e8333c', '#f6b928', '#5ab4f0']
const lightsWire = { start: [18, 12], control: [500, 74], end: [982, 12] }
const lightBulbs = Array.from({ length: 15 }, (_, index) => {
  const t = (index + 1) / 16
  const { start, control, end } = lightsWire
  const point = (k) => (1 - t) ** 2 * start[k] + 2 * (1 - t) * t * control[k] + t ** 2 * end[k]
  const slope = (k) => 2 * (1 - t) * (control[k] - start[k]) + 2 * t * (end[k] - control[k])
  const angle = (Math.atan2(slope(1), slope(0)) * 180) / Math.PI
  return { x: point(0), y: point(1), angle, color: lightColors[index % lightColors.length] }
})

function LightsBow({ x, flip }) {
  return (
    <g transform={`translate(${x} 12) scale(${flip ? -1 : 1} 1)`}>
      <path d="M0 0c-6-8-15-6-13 1 2 6 9 3 13-1zM0 0c2-9 11-11 13-5 1 6-7 7-13 5z" />
      <path d="M0 0l-7 9M0 0l5 8" />
    </g>
  )
}

function HeaderLights() {
  const { start, control, end } = lightsWire
  return (
    <svg className="header-lights" viewBox="0 0 1000 96" aria-hidden="true" focusable="false">
      <g className="header-lights-wire">
        <path d={`M${start[0]} ${start[1]}Q${control[0]} ${control[1]} ${end[0]} ${end[1]}`} />
        <LightsBow x={start[0]} />
        <LightsBow x={end[0]} flip />
      </g>
      {lightBulbs.map((bulb, index) => (
        <g
          key={index}
          transform={`translate(${bulb.x.toFixed(1)} ${bulb.y.toFixed(1)}) rotate(${bulb.angle.toFixed(1)})`}
        >
          <rect className="header-lights-cap" x="-4" y="1" width="8" height="8" rx="2" />
          <path
            className="header-lights-bulb"
            style={{ color: bulb.color }}
            fill={bulb.color}
            d="M0 8c7 0 10 8 10 15 0 8-4 13-10 13s-10-5-10-13c0-7 3-15 10-15z"
          />
        </g>
      ))}
    </svg>
  )
}

function Header({ onNavigate }) {
  return (
    <header className="site-header">
      <a
        className="brand"
        href="#top"
        aria-label={`${siteConfig.name} home`}
        onClick={(event) => {
          event.preventDefault()
          onNavigate('top')
        }}
      >
        <BreezeLogo />
        <span>{siteConfig.name}</span>
      </a>

      <nav className="nav-links" aria-label="Primary navigation">
        <div className="nav-dropdown">
          <button className="nav-dropdown-trigger" type="button" aria-haspopup="true">
            More
            <ChevronDown size={14} />
          </button>
          <div className="nav-dropdown-menu" role="menu">
            <a href={siteConfig.dailiedUrl} target="_blank" rel="noreferrer" role="menuitem">
              Dailied
            </a>
            <div className="nav-dropdown-divider" role="separator" />
            <a href={siteConfig.portfolioUrl} target="_blank" rel="noreferrer" role="menuitem">
              Portfolio
            </a>
          </div>
        </div>
        <a href={siteConfig.githubUrl} target="_blank" rel="noreferrer">
          <GitHubLogo />
          GitHub
        </a>
        <a
          href="#versions"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('versions')
          }}
        >
          <History size={16} />
          Versions
        </a>
      </nav>
      <HeaderLights />
    </header>
  )
}

function getTimeLeft(now) {
  const remaining = Math.max(0, breezeSixLaunchAt - now)
  const totalSeconds = Math.floor(remaining / 1000)

  return {
    done: remaining === 0,
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60,
  }
}

function useTimeLeft() {
  const [timeLeft, setTimeLeft] = useState(() => getTimeLeft(Date.now()))

  useEffect(() => {
    if (timeLeft.done) {
      return undefined
    }

    const tickId = window.setInterval(() => setTimeLeft(getTimeLeft(Date.now())), 1000)
    return () => window.clearInterval(tickId)
  }, [timeLeft.done])

  return timeLeft
}

const countdownUnits = [
  ['days', 'Days'],
  ['hours', 'Hours'],
  ['minutes', 'Minutes'],
  ['seconds', 'Seconds'],
]

// At launch the timer fades out and its space closes up, leaving the hero as it is without a
// timer. Pages opened after launch never show it.
function ChristmasCountdown() {
  const timeLeft = useTimeLeft()
  const [hidden, setHidden] = useState(timeLeft.done)

  if (hidden) {
    return null
  }

  const label = `${timeLeft.days} days, ${timeLeft.hours} hours, ${timeLeft.minutes} minutes until Breeze 6`

  return (
    <div
      className={`countdown-slot ${timeLeft.done ? 'countdown-slot-leaving' : ''}`}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) {
          setHidden(true)
        }
      }}
    >
      <div className="countdown-slot-inner">
        <div className="countdown">
          <span className="countdown-eyebrow">
            <Snowflake size={14} />
            Breeze 6 arrives Christmas Day
          </span>
          <div className="countdown-tiles" role="timer" aria-label={label}>
            {countdownUnits.map(([key, unitLabel]) => (
              <div className="countdown-tile" key={key} aria-hidden="true">
                <span className="countdown-value">{String(timeLeft[key]).padStart(2, '0')}</span>
                <span className="countdown-unit">{unitLabel}</span>
              </div>
            ))}
          </div>
          <span className="countdown-caption">25 December, 00:00 GMT</span>
        </div>
      </div>
    </div>
  )
}

// The page is divided into bands of snow, each with its own flakes at fixed places. The flakes
// scroll with the page but don't depend on its height, so nothing shifts or thins out when the
// page grows (opening a changelog area). Only the bands around the screen are drawn.
const snowBandHeight = 1200
const flakesPerSnowBand = 40

function getSnowflakes(band) {
  return Array.from({ length: flakesPerSnowBand }, (_, flakeIndex) => {
    const index = band * flakesPerSnowBand + flakeIndex
    const random = (offset) => {
      const x = Math.sin(index * 12.9898 + offset * 78.233) * 43758.5453
      return x - Math.floor(x)
    }
    return {
      left: `${(random(1) * 100).toFixed(2)}%`,
      top: `${((band + random(7)) * snowBandHeight).toFixed(0)}px`,
      size: `${(2 + random(2) * 4).toFixed(1)}px`,
      duration: `${(9 + random(3) * 12).toFixed(1)}s`,
      delay: `${(-random(4) * 20).toFixed(1)}s`,
      drift: `${(random(5) * 60 - 30).toFixed(0)}px`,
      opacity: (0.25 + random(6) * 0.5).toFixed(2),
    }
  })
}

const SnowBand = memo(function SnowBand({ band }) {
  return getSnowflakes(band).map((flake, index) => (
    <span
      key={index}
      style={{
        left: flake.left,
        top: flake.top,
        width: flake.size,
        height: flake.size,
        '--snow-opacity': flake.opacity,
        animationDuration: flake.duration,
        animationDelay: flake.delay,
        '--snow-drift': flake.drift,
      }}
    />
  ))
})

// A flake falls from 60vh above its place to 60vh below it, so a screen's margin either way
// covers every flake that can be seen.
function getSnowBands() {
  const { innerHeight, scrollY } = window
  return {
    first: Math.max(0, Math.floor((scrollY - innerHeight) / snowBandHeight)),
    last: Math.floor((scrollY + innerHeight * 2) / snowBandHeight),
  }
}

function Snowfall() {
  const [bands, setBands] = useState(getSnowBands)

  useEffect(() => {
    const update = () => {
      const next = getSnowBands()
      setBands((current) =>
        current.first === next.first && current.last === next.last ? current : next,
      )
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  return (
    <div className="snowfall" aria-hidden="true">
      {Array.from({ length: bands.last - bands.first + 1 }, (_, index) => (
        <SnowBand key={bands.first + index} band={bands.first + index} />
      ))}
    </div>
  )
}

function Hero({
  activeCraigTarget,
  craigDropId,
  latestRelease,
  onCraigSurprise,
  onNavigate,
  sharedGame,
  sharedGameId,
}) {
  const [showScrollCue, setShowScrollCue] = useState(true)
  const [hasDownloaded, setHasDownloaded] = useState(false)
  const downloadMessageTimerRef = useRef(null)

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollCue(window.scrollY < 80)
    }

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })

    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    return () => {
      if (downloadMessageTimerRef.current) {
        window.clearTimeout(downloadMessageTimerRef.current)
      }
    }
  }, [])

  return (
    <section className="hero" id="top">
      {craigDropId > 0 ? (
        <div key={`wind-${craigDropId}`} className="wind-burst" aria-hidden="true">
          {Array.from({ length: 18 }, (_, index) => (
            <span key={index} />
          ))}
        </div>
      ) : null}
      <div className={`hero-inner ${sharedGame.ready ? '' : 'hero-inner-waiting'}`}>
        <button
          className={`hero-logo-button ${activeCraigTarget === 'hero' ? 'craig-shake' : ''}`}
          type="button"
          aria-label="Drop Craig"
          onClick={() => onCraigSurprise('hero')}
        >
          <BreezeLogo />
        </button>
        <h1>
          <button
            className={`hero-title-button ${activeCraigTarget === 'hero' ? 'craig-shake' : ''}`}
            type="button"
            onClick={() => onCraigSurprise('hero')}
          >
            {siteConfig.name}
          </button>
        </h1>
        {sharedGameId ? (
          <SharedGameCard
            gameId={sharedGameId}
            name={sharedGame.name}
            coverUrl={sharedGame.coverUrl}
          />
        ) : (
          <>
            <p>{siteConfig.tagline}</p>
            <ChristmasCountdown />
          </>
        )}
        <a
          className={`download-button ${hasDownloaded ? 'download-button-complete' : ''}`}
          href={latestRelease.downloadUrl}
          download
          onClick={() => {
            setHasDownloaded(true)
            if (downloadMessageTimerRef.current) {
              window.clearTimeout(downloadMessageTimerRef.current)
            }
            downloadMessageTimerRef.current = window.setTimeout(() => {
              setHasDownloaded(false)
            }, 2200)
          }}
        >
          <Download className="download-button-icon" size={20} />
          <span className="download-button-text">
            {hasDownloaded ? 'Thanks for downloading!' : 'Download for Windows'}
          </span>
        </a>
        <span className="hero-version">
          {latestRelease.version} · {latestRelease.date}
        </span>
      </div>
      <a
        className={`scroll-cue ${showScrollCue ? '' : 'scroll-cue-hidden'}`}
        href="#versions"
        aria-label="Scroll to version history"
        onClick={(event) => {
          event.preventDefault()
          onNavigate('versions')
        }}
      >
        <ChevronDown size={22} />
      </a>
    </section>
  )
}

// The Breeze app's "Latest" sparkle (a large and a small star), the same drawing as in the client.
function LatestSparkle() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.15"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
    </svg>
  )
}

// One area of a full changelog, folded until it is opened. Its changes render from the moment it
// opens until it has finished closing, so both directions animate.
function ChangelogArea({ section }) {
  const [open, setOpen] = useState(false)
  const [rendered, setRendered] = useState(false)
  const contentId = useId()
  const contentRef = useRef(null)
  // Where a slide that was interrupted had got to, so the next one carries on from there.
  const interruptedRef = useRef(null)

  useLayoutEffect(() => {
    const content = contentRef.current
    if (!rendered || !content) {
      return undefined
    }

    // Areas are many screens tall. Sliding only the first screenful keeps the movement visible;
    // the rest is below the fold when it appears or goes.
    const unfolded = { height: `${Math.min(content.scrollHeight, window.innerHeight)}px`, opacity: 1 }
    const folded = { height: '0px', opacity: 0 }
    const from = interruptedRef.current ?? (open ? folded : unfolded)
    interruptedRef.current = null

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const slide = content.animate([from, open ? unfolded : folded], {
      duration: reducedMotion ? 1 : 320,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: open ? 'none' : 'forwards',
    })
    slide.onfinish = () => {
      if (!open) {
        setRendered(false)
      }
    }

    return () => {
      if (slide.playState === 'running') {
        const { height, opacity } = window.getComputedStyle(content)
        interruptedRef.current = { height, opacity }
      }
      slide.cancel()
    }
  }, [open, rendered])

  return (
    <div className={`changelog-area ${open ? 'open' : ''}`}>
      <button
        className="changelog-area-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => {
          setRendered(true)
          setOpen(!open)
        }}
      >
        <ChevronDown size={16} />
        <span>{section.heading}</span>
        <span className="changelog-count">
          {section.items.length} {section.items.length === 1 ? 'change' : 'changes'}
        </span>
      </button>
      <div className="changelog-area-content" id={contentId} ref={contentRef}>
        {rendered ? (
          <div className="changelog-area-body">
            {section.groups.map((group, groupIndex) => (
              <div className="changelog-group" key={groupIndex}>
                {group.heading ? <h5>{group.heading}</h5> : null}
                {group.topics.map((topic, topicIndex) => (
                  <div key={topicIndex}>
                    {topic.heading ? <h6>{topic.heading}</h6> : null}
                    <ul>
                      {topic.items.map((item, itemIndex) => (
                        <li key={itemIndex}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function VersionCard({ release, delay = 0, hidden = false }) {
  const [expanded, setExpanded] = useState(false)
  // A full changelog opens with its headline features; the rest is one folded area each.
  const isFullChangelog = Boolean(release.sections[0]?.groups)
  const visibleCount = isFullChangelog ? 1 : 2
  const visibleSections = release.sections.slice(0, visibleCount)
  const extraSections = release.sections.slice(visibleCount)

  return (
    <Reveal as="article" className="version-card" delay={delay} hidden={hidden}>
      <div className="version-topline">
        <div className="version-title-row">
          <h3>{release.version}</h3>
          {release.label ? (
            <span
              className={`release-label ${
                release.label.toLowerCase() === 'unsupported' ? 'release-label-danger' : ''
              }`}
            >
              {release.label.toLowerCase() === 'unsupported' ? (
                <CircleAlert size={12} />
              ) : (
                <LatestSparkle />
              )}
              {release.label}
            </span>
          ) : null}
        </div>

        <div className="version-meta">
          <span>
            <Calendar size={16} />
            {release.date}
          </span>
          {typeof release.downloads === 'number' ? (
            <span title={`${release.downloads.toLocaleString('en-US')} downloads`}>
              <Download size={16} />
              {release.downloads.toLocaleString('en-US')}
            </span>
          ) : null}
          {release.downloadUrl ? (
            <a
              className="small-download"
              href={release.downloadUrl}
              download
            >
              <Download size={16} />
              Download
            </a>
          ) : (
            <span
              className="small-download small-download-disabled"
              title="No installer is available for this version"
              aria-disabled="true"
            >
              <Download size={16} />
              Unavailable
            </span>
          )}
        </div>
      </div>

      <div className="release-notes">
        {visibleSections.map((section) => (
          <section key={section.heading}>
            <h5>{section.heading}</h5>
            <ul>
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
        {extraSections.length > 0 ? (
          <div className={`release-notes-extra ${expanded ? 'expanded' : ''}`}>
            <div className="release-notes-extra-inner">
              {extraSections.map((section) =>
                section.groups ? (
                  <ChangelogArea key={section.heading} section={section} />
                ) : (
                  <section key={section.heading}>
                    <h5>{section.heading}</h5>
                    <ul>
                      {section.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ),
              )}
            </div>
          </div>
        ) : null}
      </div>

      {extraSections.length > 0 ? (
        <button className="show-more" type="button" onClick={() => setExpanded((value) => !value)}>
          <ChevronDown size={17} className={expanded ? 'rotated' : ''} />
          {expanded ? 'Show less' : isFullChangelog ? 'Show full changelog' : 'Show more'}
        </button>
      ) : null}
    </Reveal>
  )
}

function VersionHistory({ releases }) {
  const [query, setQuery] = useState('')
  const [hasSearched, setHasSearched] = useState(false)
  const listRef = useRef(null)
  const playMotionRef = useRef(null)

  // Only the visitor's own searching animates, never live release data arriving.
  const search = (nextQuery) => {
    playMotionRef.current = captureListMotion(listRef.current)
    setHasSearched(true)
    setQuery(nextQuery)
  }

  useLayoutEffect(() => {
    playMotionRef.current?.()
    playMotionRef.current = null
  }, [query])

  const filteredVersions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    if (!normalizedQuery) {
      return releases
    }

    return releases.filter((release) => {
      const searchable = [
        release.version,
        release.label,
        release.date,
        ...release.sections.flatMap((section) => [section.heading, ...section.items]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return searchable.includes(normalizedQuery)
    })
  }, [query, releases])

  return (
    <section className={`section version-section ${query ? 'searching' : ''}`} id="versions">
      <Reveal className="section-heading version-heading">
        <h2>Version History</h2>
      </Reveal>

      <Reveal className="search-box" delay={70}>
        <Search size={15} />
        <input
          type="search"
          aria-label="Search versions or changes"
          placeholder="Search versions or changes..."
          value={query}
          onChange={(event) => search(event.target.value)}
        />
        <button
          className="search-clear"
          type="button"
          aria-label="Clear search"
          disabled={!query}
          onClick={() => search('')}
        >
          <X size={12} />
        </button>
      </Reveal>

      {/* Versions that don't match are hidden, not removed, so they keep their open changelogs. */}
      <div className={`versions-list ${hasSearched ? 'searched' : ''}`} ref={listRef}>
        {releases.map((release, index) => (
          <VersionCard
            key={release.version}
            release={release}
            delay={Math.min(index * 55, 220)}
            hidden={!filteredVersions.includes(release)}
          />
        ))}
      </div>

      {filteredVersions.length === 0 ? (
        <p className="empty-state">No releases match that search.</p>
      ) : null}
    </section>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <BreezeLogo />
      <span>{siteConfig.name}</span>
      <p>© 2026 Devanand Asai. All rights reserved.</p>
    </footer>
  )
}

// Lets the hero finish fading in (560ms) before the browser asks to open Breeze over it.
const openBreezeDelayMs = 650

function App() {
  const liveVersions = useLiveVersions()
  const [sharedGameId] = useState(getSharedGameId)
  const sharedGame = useSharedGame(sharedGameId)

  useEffect(() => {
    if (!sharedGameId || !sharedGame.ready) {
      return undefined
    }

    const openBreezeTimer = window.setTimeout(() => {
      window.location.replace(getBreezeGameUrl(sharedGameId))
    }, openBreezeDelayMs)

    return () => window.clearTimeout(openBreezeTimer)
  }, [sharedGameId, sharedGame.ready])

  const [craigDropId, setCraigDropId] = useState(0)
  const [activeCraigTarget, setActiveCraigTarget] = useState(null)
  const craigTimerRef = useRef(null)
  const craigLockRef = useRef(false)

  const triggerCraigSurprise = useCallback((target, event) => {
    if (craigLockRef.current) {
      event?.preventDefault()
      return
    }

    craigLockRef.current = true
    setCraigDropId((currentId) => currentId + 1)
    setActiveCraigTarget(target)

    if (craigTimerRef.current) {
      window.clearTimeout(craigTimerRef.current)
    }

    craigTimerRef.current = window.setTimeout(() => {
      setActiveCraigTarget(null)
      craigLockRef.current = false
    }, 1800)
  }, [])

  useEffect(() => {
    return () => {
      if (craigTimerRef.current) {
        window.clearTimeout(craigTimerRef.current)
      }
    }
  }, [])

  return (
    <div className="site-shell">
      <AmbientBackground />
      <Snowfall />
      <Header onNavigate={scrollToSection} />
      <main>
        <Hero
          activeCraigTarget={activeCraigTarget}
          craigDropId={craigDropId}
          latestRelease={liveVersions[0]}
          onCraigSurprise={triggerCraigSurprise}
          onNavigate={scrollToSection}
          sharedGame={sharedGame}
          sharedGameId={sharedGameId}
        />
        <VersionHistory releases={liveVersions} />
      </main>
      {craigDropId > 0 ? (
        <img
          key={craigDropId}
          className="craig-sprite"
          src={`${assetBaseUrl}craig.png`}
          alt=""
          aria-hidden="true"
        />
      ) : null}
      <Footer />
    </div>
  )
}

export default App
