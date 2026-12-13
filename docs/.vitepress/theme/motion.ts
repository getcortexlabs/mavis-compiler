import { createWebRuntime, type WebRuntime } from '@rafaelaugusto/jolt/web'
import { press } from '@rafaelaugusto/jolt/web/press'
import { onMounted, onUnmounted, type Directive } from 'vue'

/**
 * A Jolt runtime for one mounted part of the site. It is made on first use, which is always in
 * the browser, and follows the visitor's preference for reduced motion.
 */
export function useMotion(setup?: (motion: WebRuntime) => void | (() => void)): () => WebRuntime {
  let runtime: WebRuntime | undefined
  let cleanup: (() => void) | void
  const motion = () => (runtime ??= createWebRuntime(document, { reducedMotion: 'user' }))
  onMounted(() => {
    cleanup = setup?.(motion())
  })
  onUnmounted(() => {
    cleanup?.()
    runtime?.dispose()
    runtime = undefined
  })
  return motion
}

/** `v-press`: the element gives under a finger or a pointer, as a native control does. */
export function pressable(motion: () => WebRuntime): Directive<HTMLElement, number | undefined> {
  return {
    mounted(element, { value = 0.96 }) {
      press(motion(), element, { scale: value }, { transition: 'snappy' })
    },
    beforeUnmount(element) {
      motion().release(element)
    },
  }
}

/** Calls back once, the first time an element comes into view. */
export function onceVisible(target: Element, entered: () => void, threshold = 0.3): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      entered()
    },
    { threshold },
  )
  observer.observe(target)
  return () => observer.disconnect()
}
