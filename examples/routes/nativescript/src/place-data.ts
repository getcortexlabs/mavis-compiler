import { defineRouteLoader } from 'vue-router-ns'

const publicPlaces = {}
export const placeData = defineRouteLoader(
  async ({ to }) => {
    const { destinations } = await import('./catalog')
    return destinations.find((city) => city.id === String(to.params.id)) ?? null
  },
  {
    preload: {
      scope: () => publicPlaces,
      authorize: ({ to }) => to.path.startsWith('/saved/'),
    },
  },
)
