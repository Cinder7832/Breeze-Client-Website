// The motion of the app's list searches (Analytics > Developers, grid-filter-motion.js): items that
// stay glide to their new spot, items that come back fade and rise in one after another. Items that
// go fade and drop out, like the app's Downloads search (downloads-search.js).
const motionId = 'list-filter'
const easing = 'cubic-bezier(.22, .72, .2, 1)'
const moveMs = 320
const enterMs = 300
const staggerMs = 28
const maxStaggerSteps = 10
const leaveMs = 180
// Lets what is leaving fade most of the way before anything comes in over the same spot.
const enterAfterLeaveMs = 90
const viewportMargin = 80

// Hidden items that are still fading out, with their animation.
const leaving = new WeakMap()

const isNearViewport = (rect) =>
  rect.height > 0 && rect.bottom > -viewportMargin && rect.top < window.innerHeight + viewportMargin

// Ends an item's fade-out (if any) and hands its layout back to the stylesheet.
function settle(item) {
  leaving.get(item)?.cancel()
  leaving.delete(item)
  for (const property of ['display', 'position', 'top', 'left', 'width', 'pointer-events']) {
    item.style.removeProperty(property)
  }
}

// Fades out an item that was just hidden. It is lifted out of the layout where it was, so the
// items that stay can move into place at the same time.
function leave(item, previous, listRect) {
  Object.assign(item.style, {
    display: 'block',
    position: 'absolute',
    top: `${previous.top - listRect.top}px`,
    left: `${previous.left - listRect.left}px`,
    width: `${previous.width}px`,
    pointerEvents: 'none',
  })
  const animation = item.animate(
    [
      { opacity: previous.opacity, translate: '0px 0px', scale: '1' },
      { opacity: 0, translate: '0px 6px', scale: '0.98' },
    ],
    { duration: leaveMs, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' },
  )
  leaving.set(item, animation)
  animation.onfinish = () => settle(item)
}

// Measures the list's items before they are filtered. Call the returned function once the list has
// changed to play the motion; null when nothing should move. The items must stay in the DOM.
export function captureListMotion(list) {
  if (!list || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return null
  }

  const before = new Map()
  for (const item of list.children) {
    // Measured before cancelling, so an interrupted glide carries on from where it is.
    const rect = item.getBoundingClientRect()
    const opacity = Number(window.getComputedStyle(item).opacity)
    item
      .getAnimations()
      .filter((animation) => animation.id === motionId)
      .forEach((animation) => animation.cancel())
    if (isNearViewport(rect)) {
      before.set(item, { left: rect.left, top: rect.top, width: item.offsetWidth, opacity })
    }
  }

  return () => {
    const items = [...list.children]
    // An item that matches again mid-fade returns to the layout before anything is measured.
    items.filter((item) => !item.hidden && leaving.has(item)).forEach(settle)

    const listRect = list.getBoundingClientRect()
    const goingItems = items.filter((item) => item.hidden && before.has(item) && !leaving.has(item))
    goingItems.forEach((item) => leave(item, before.get(item), listRect))

    const enterDelay = goingItems.length > 0 ? enterAfterLeaveMs : 0
    let enterStep = 0
    for (const item of items) {
      if (item.hidden) {
        continue
      }

      const rect = item.getBoundingClientRect()
      const previous = before.get(item)
      if (rect.height === 0 || (!previous && !isNearViewport(rect))) {
        continue
      }

      if (previous) {
        const x = previous.left - rect.left
        const y = previous.top - rect.top
        if (Math.abs(x) < 1 && Math.abs(y) < 1 && previous.opacity >= 0.99) {
          continue
        }
        // Version cards can be many screens tall, so one pushed far down only glides off the screen.
        const endY = Math.min(0, window.innerHeight + viewportMargin - rect.top)
        item.animate(
          [
            { translate: `${x}px ${y}px`, opacity: previous.opacity },
            { translate: `0px ${endY}px`, opacity: 1 },
          ],
          { id: motionId, duration: moveMs, easing },
        )
      } else {
        item.animate(
          [
            { opacity: 0, translate: '0px 10px', scale: '0.97' },
            { opacity: 1, translate: '0px 0px', scale: '1' },
          ],
          {
            id: motionId,
            duration: enterMs,
            delay: enterDelay + Math.min(enterStep, maxStaggerSteps) * staggerMs,
            easing,
            fill: 'backwards',
          },
        )
        enterStep += 1
      }
    }
  }
}
