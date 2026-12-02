import {build} from 'esbuild';
await build({entryPoints:['src/index.ts'],bundle:true,platform:'node',format:'esm',target:'node22',outdir:'dist',sourcemap:true,external:['postgres','dotenv']});
