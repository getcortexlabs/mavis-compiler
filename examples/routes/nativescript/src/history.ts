import { ApplicationSettings } from '@nativescript/core'
import type { SavedStacks } from 'vue-router-ns'

const key = 'routes.history'
export const history = {
  maxAge: 30 * 60 * 1000,
  save(snapshot: SavedStacks | null) {
    if (snapshot) ApplicationSettings.setString(key, JSON.stringify(snapshot))
    else ApplicationSettings.remove(key)
  },
  load(): SavedStacks | null {
    try {
      const navigation = JSON.parse(ApplicationSettings.getString(key, 'null'))
      if (
        navigation?.version !== 2 ||
        !Number.isFinite(navigation.savedAt) ||
        !navigation.stacks ||
        typeof navigation.stacks !== 'object' ||
        !Object.values(navigation.stacks).every(
          (stack) => Array.isArray(stack) && stack.every((route) => typeof route === 'string'),
        )
      )
        return null
      return navigation
    } catch {
      return null
    }
  },
}
