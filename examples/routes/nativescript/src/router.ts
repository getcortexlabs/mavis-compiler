import { createRouter } from 'vue-router-ns'
import { history } from './history'
import { placeData } from './place-data'
import Explore from './Explore.vue'
import Saved from './Saved.vue'
import { signedIn } from './session'

export const router = createRouter({
  restore: history,
  preload: { concurrency: 2, maxEntries: 8, ttl: 30_000 },
  preloadData: { concurrency: 2, maxEntries: 8, ttl: 30_000 },
  links: {
    schemes: ['mavisroutes'],
    frame: (location) => {
      const tab = location.path.split('/')[1]
      return ['saved'].includes(tab) ? tab : 'explore'
    },
  },
  diagnostics: { maxEvents: 50, recording: { maxRecords: 100, maxBytes: 128 * 1024 } },
  routes: [
    {
      path: '/trips/:id',
      meta: { requiresSession: true, tabBarVisibility: 'hidden' },
      children: [{ path: 'plan', component: () => import('./TripPage.vue') }],
    },
    {
      path: '/login',
      modal: {
        ios: { detents: ['large'], grabber: true },
        android: { sheet: { state: 'expanded', skipCollapsed: true } },
      },
      component: () => import('./SignIn.vue'),
    },
    { path: '/notes', modal: true, component: () => import('./Notes.vue') },
    { path: '/', component: Explore },
    {
      path: '/saved',
      component: Saved,
      children: [
        {
          path: ':id',
          name: 'place',
          meta: { loaders: placeData },
          component: () => import('./Place.vue'),
          children: [
            {
              path: 'map',
              component: () => import('./MapPage.vue'),
              props: true,
              meta: { tabBarVisibility: 'hidden' },
            },
          ],
        },
      ],
    },
  ],
})

router.beforeEach((to) => {
  if (to.meta.requiresSession && !signedIn.value)
    return { path: '/login', query: { next: to.fullPath } }
})
