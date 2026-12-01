import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths make the build work both at a custom domain
  // and at https://username.github.io/repository-name/.
  base: './',
  server: {
    host: true,
  },
  build: {
    // Safari 14+/Firefox 90+ понимают ES2020; более старый таргет
    // раздувает бандл полифиллами без пользы для Phaser 4.
    target: 'es2020',
  },
});
