// The motion of the app's list searches (Analytics > Developers, grid-filter-motion.js): items that
// stay glide to their new spot, items that come back fade and rise in one after another.
const motionId = 'list-filter'
const easing = 'cubic-bezier(.22, .72, .2, 1)'
const moveMs = 320
const enterMs = 300
const staggerMs = 28
const maxStaggerSteps = 10
const viewportMargin = 80

const isNearViewport = (rect) =>
  rect.height > 0 && rect.bottom > -viewportMargin && rect.top < window.innerHeight + viewportMargin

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
      before.set(item, { left: rect.left, top: rect.top, opacity })
    }
  }

  return () => {
    let enterStep = 0
    for (const item of list.children) {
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
            delay: Math.min(enterStep, maxStaggerSteps) * staggerMs,
            easing,
            fill: 'backwards',
          },
        )
        enterStep += 1
      }
    }
  }
}
