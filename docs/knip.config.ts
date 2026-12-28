import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: [
    // Next.js app router entry points
    'app/**/{page,layout,error,loading,not-found,route,template,default}.{ts,tsx}',
    'app/**/sitemap.ts',
    // Config files
    'content-collections.ts',
  ],
  project: ['**/*.{ts,tsx,css}', '!.content-collections/**'],
  ignoreDependencies: [
    // postcss-load-config is a peer dependency of postcss, resolved at runtime
    'postcss-load-config',
    // unist is a type-only stub resolved automatically via @types/unist
    'unist',
  ],
  ignoreExportsUsedInFile: true,
};

export default config;
