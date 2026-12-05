import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

let source: string;

export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', port: 5173 },
  build: { copyPublicDir: false },
  plugins: [{
    name: 'runtime-public-assets',
    apply: 'build',
    configResolved(config) {
      source = config.publicDir;
    },
    writeBundle({ dir }) {
      if (!dir) throw new Error('Runtime assets require a build output directory');
      const atlas = join(source, 'art/passengers');
      // Leave provenance and rebuild inputs in place for the repository verification tools.
      cpSync(source, dir, {
        recursive: true,
        filter: file => file !== join(atlas, 'originals') && file !== join(atlas, 'build-recipe.json'),
      });
      const index = join(dir, 'art/passengers/atlas.json');
      writeFileSync(index, JSON.stringify(JSON.parse(readFileSync(index, 'utf8'))));
    },
  }],
});
