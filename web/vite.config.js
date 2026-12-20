import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({ plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'webview' } } })], server: { proxy: Object.fromEntries(['/api', '/wordcraft', '/fonts'].map((p) => [p, 'http://127.0.0.1:8743'])) } });
