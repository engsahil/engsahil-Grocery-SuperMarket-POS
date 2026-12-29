import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "dist");
const publicPaths = ["index.html", "css", "js", "docs"];
const required = ["index.html", "css/styles.css", "js/app.js", "js/db.js", "js/demo-data.js", "js/modules/settings.js", "docs/DEPLOYMENT.md"];
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

for (const relative of required) {
  if (!existsSync(join(root, relative))) throw new Error(`Missing required source file: ${relative}`);
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const relative of publicPaths) cpSync(join(root, relative), join(output, relative), { recursive: true });

for (const page of ["index.html"]) {
  const html = readFileSync(join(output, page), "utf8");
  const localAssets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((value) => !/^(?:https?:|data:|#|\/\/)/.test(value));
  for (const asset of localAssets) {
    if (!existsSync(join(output, asset))) throw new Error(`Built ${page} references a missing asset: ${asset}`);
  }
}

function listFiles(absolute, prefix) {
  if (statSync(absolute).isFile()) return [prefix];
  return readdirSync(absolute).flatMap((name) => {
    const child = join(absolute, name);
    const childPrefix = prefix ? `${prefix}/${name}` : name;
    return listFiles(child, childPrefix);
  });
}

const manifest = publicPaths.flatMap((relative) => listFiles(join(output, relative), relative)).sort();
writeFileSync(join(output, "build-manifest.json"), JSON.stringify({ appVersion: pkg.version, files: manifest }, null, 2) + "\n");
console.log(`Built GroceryPOS v${pkg.version} in ${output} (${manifest.length} static files plus build-manifest.json)`);
