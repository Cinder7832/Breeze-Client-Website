// The app's auto-hiding scrollbar (runtime/scrollbar-activity.js) for the page: it fades in while
// the mouse moves or the page scrolls, and out about a second after both stop, or straight away
// when the mouse leaves the window. The look and the fades are in index.css.
const activeClass = 'scrollbar-active'
const idleDelayMs = 1000
// A hand resting on the mouse shouldn't keep the bar up.
const jitterPx = 3
const scrollbarHitPx = 12

export function startScrollbarActivity() {
  const root = document.documentElement
  let idleTimer = null
  let pointer = null
  let shownAt = null

  const isPointerOnScrollbar = () => pointer !== null && pointer.x >= window.innerWidth - scrollbarHitPx

  const hide = () => {
    window.clearTimeout(idleTimer)
    root.classList.remove(activeClass)
  }

  const show = () => {
    root.classList.add(activeClass)
    window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(() => (isPointerOnScrollbar() ? show() : hide()), idleDelayMs)
  }

  const onPointerMove = (event) => {
    if (event.pointerType !== 'mouse') {
      return
    }
    pointer = { x: event.clientX, y: event.clientY }
    const moved =
      !shownAt ||
      Math.abs(pointer.x - shownAt.x) >= jitterPx ||
      Math.abs(pointer.y - shownAt.y) >= jitterPx
    if (moved) {
      shownAt = pointer
      show()
    }
  }

  const onPointerLeave = () => {
    pointer = null
    shownAt = null
    hide()
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true })
  document.addEventListener('scroll', show, { passive: true })
  root.addEventListener('pointerleave', onPointerLeave)
  window.addEventListener('blur', onPointerLeave)
}
