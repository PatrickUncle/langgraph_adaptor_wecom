import * as esbuild from "esbuild";
import { mkdir, readFile, writeFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.resolve(rootDir, "dist");

async function main() {
  await mkdir(outDir, { recursive: true });

  // 1. Build JS with esbuild
  await esbuild.build({
    entryPoints: [path.resolve(rootDir, "index.ts")],
    outdir: outDir,
    platform: "node",
    format: "esm",
    sourcemap: true,
    bundle: true,
    packages: "external",
  });

  // 2. Generate .d.ts declarations with tsc
  execSync("npx tsc --emitDeclarationOnly --outDir dist --noEmit false", {
    cwd: rootDir,
    stdio: "pipe",
  });

  // 3. Post-process all .d.ts files: replace .ts imports with .js
  await fixDtsImports(outDir);

  console.log(`Built to ${outDir}`);
}

async function fixDtsImports(dir: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "types") {
        await fixDtsImports(full);
      }
    } else if (entry.name.endsWith(".d.ts")) {
      let content = await readFile(full, "utf8");
      content = content.replace(/(["']\.[^"']*)\.ts(["'])/g, "$1.js$2");
      await writeFile(full, content, "utf8");
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
