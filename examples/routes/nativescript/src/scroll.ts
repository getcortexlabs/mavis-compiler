import type { EventData, ScrollView } from '@nativescript/core'
import { usePageState } from 'vue-router-ns'

export function useTravelScroll() {
  let top = 0
  let waiting: number | undefined
  let viewport: ScrollView | undefined

  function measure({ object }: EventData) {
    viewport = object as ScrollView
    if (waiting === undefined || viewport.scrollableHeight < waiting) return
    const y = waiting
    waiting = undefined
    viewport.scrollToVerticalOffset(y, false)
    top = y
  }

  function moved({ object }: EventData) {
    if (waiting === undefined) top = (object as ScrollView).verticalOffset
  }

  usePageState('position', {
    save: () => ({ offset: waiting ?? top }),
    restore(saved) {
      if (!Number.isFinite(saved.offset) || saved.offset < 0) return
      waiting = saved.offset
      if (viewport) measure({ object: viewport, eventName: 'restore' })
    },
  })
  return { measure, moved }
}
