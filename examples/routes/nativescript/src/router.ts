import { createRouter } from 'vue-router-ns'
import Explore from './Explore.vue'
import Saved from './Saved.vue'

export const router = createRouter({
  routes: [
    { path: '/', component: Explore },
    {
      path: '/saved',
      component: Saved,
      children: [
        {
          path: ':id',
          name: 'place',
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
