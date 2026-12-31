import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outputDirectory = fileURLToPath(new URL('../dist/', import.meta.url));

async function visit(directory) {
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await visit(absolutePath);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;

    const relativeDirectory = path.relative(path.dirname(absolutePath), outputDirectory);
    const prefix = relativeDirectory ? `${relativeDirectory.replaceAll(path.sep, '/')}/` : './';
    const html = await readFile(absolutePath, 'utf8');
    const adjustedHtml = html
      .replaceAll('"/_astro/', `"${prefix}_astro/`)
      .replaceAll("'/_astro/", `'${prefix}_astro/`)
      .trimEnd();
    await writeFile(absolutePath, adjustedHtml);
  }
}

await visit(outputDirectory);
