import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('./web',import.meta.url)),publicDir:fileURLToPath(new URL('../public',import.meta.url)),plugins:[react()],define:{__WALLET_STANDALONE__:'true'},build:{outDir:fileURLToPath(new URL('./public',import.meta.url)),emptyOutDir:true}});
