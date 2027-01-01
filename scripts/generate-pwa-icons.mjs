#!/usr/bin/env node

/**
 * Generates the PWA and home-screen icons in public/icons/ from the logo.
 *
 *   node scripts/generate-pwa-icons.mjs
 *
 * Re-run after changing public/cubedev_logo.png. The background is the dark
 * theme's --background (blue scheme), matching the manifest's
 * background_color so the splash screen and icon read as one surface.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOURCE = path.join(ROOT, "public", "cubedev_logo.png");
const OUT = path.join(ROOT, "public", "icons");
const BACKGROUND = "#0a0a0f";

/**
 * The logo, trimmed and fitted into `size` with `inset` of it left empty on
 * every side, on a solid background. Maskable icons need the art inside the
 * central 80% safe zone, so they use a larger inset.
 */
async function icon(size, inset, file) {
  const art = Math.round(size * (1 - 2 * inset));
  const logo = await sharp(SOURCE)
    .trim()
    .resize(art, art, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 4, background: BACKGROUND },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png()
    .toFile(path.join(OUT, file));
  console.log(`wrote public/icons/${file}`);
}

await mkdir(OUT, { recursive: true });
await icon(192, 0.1, "icon-192.png");
await icon(512, 0.1, "icon-512.png");
await icon(512, 0.2, "icon-maskable-512.png");
// iOS ignores transparency and the manifest: it needs its own opaque icon.
await icon(180, 0.12, "apple-touch-icon.png");
