import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
    resolve: {
        // The sources import each other as "src/..." (tsconfig baseUrl); vite does not
        // read tsconfig, so mirror the mapping here.
        alias: { src: root + 'src' }
    },
    test: {
        setupFiles: [root + 'tests/setup.ts']
    }
});
