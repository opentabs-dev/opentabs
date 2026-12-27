import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y'],
  framework: '@storybook/react-vite',
  viteFinal: viteConfig => ({
    ...viteConfig,
    plugins: [...(viteConfig.plugins ?? []), react({ compiler: true }), tailwindcss()],
  }),
};

export default config;
