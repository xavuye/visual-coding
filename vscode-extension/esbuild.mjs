import * as esbuild from 'esbuild';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isWatch = process.argv.includes('--watch');

/** Resolve .js imports to .ts files (TypeScript ESM interop) */
const tsResolvePlugin = {
  name: 'ts-resolve',
  setup(build) {
    build.onResolve({ filter: /\.js$/ }, args => {
      if (args.kind === 'entry-point') return;
      const tsPath = args.path.replace(/\.js$/, '.ts');
      const resolved = path.resolve(path.dirname(args.resolveDir), tsPath);
      try {
        readFileSync(resolved);
        return { path: resolved };
      } catch {
        // Not a .ts file, let esbuild resolve normally
      }
    });
  },
};

const buildOptions = {
  entryPoints: [path.join(__dirname, 'src', 'extension.ts')],
  bundle: true,
  outfile: path.join(__dirname, 'out', 'extension.js'),
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  external: ['vscode'],
  sourcemap: true,
  minify: false,
  plugins: [tsResolvePlugin],
  // Tell esbuild about TypeScript loader for both .ts and aliased imports
  loader: { '.ts': 'ts' },
};

if (isWatch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await esbuild.build(buildOptions);
  console.log('Extension built successfully → out/extension.js');
}
