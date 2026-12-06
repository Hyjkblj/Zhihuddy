import { cp, mkdir } from "node:fs/promises"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))
const src = join(root, "..", "src", "desktop")
const out = join(root, "..", "dist-cjs", "desktop")

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true })
  await cp(from, to)
}

await copy(join(src, "renderer", "index.html"), join(out, "renderer", "index.html"))
await copy(join(src, "renderer", "pet.css"), join(out, "renderer", "pet.css"))
await copy(join(src, "guide", "guide.html"), join(out, "guide", "guide.html"))
await copy(join(src, "guide", "guide.css"), join(out, "guide", "guide.css"))
await copy(join(src, "settings", "settings.html"), join(out, "settings", "settings.html"))
await copy(join(src, "settings", "settings.css"), join(out, "settings", "settings.css"))
await copy(join(src, "quota", "quota.html"), join(out, "quota", "quota.html"))
await copy(join(src, "quota", "quota.css"), join(out, "quota", "quota.css"))

for (const icon of ["tray-32.png", "tray-16.png", "icon-256.png"]) {
  const from = join(src, "renderer", "assets", icon)
  if (existsSync(from)) await copy(from, join(out, "renderer", "assets", icon))
}

const font = join(src, "renderer", "assets", "kuaile.ttf")
if (existsSync(font)) {
  await copy(font, join(out, "renderer", "assets", "kuaile.ttf"))
  await copy(font, join(out, "guide", "assets", "kuaile.ttf"))
  await copy(font, join(out, "settings", "assets", "kuaile.ttf"))
  console.log("copied font")
}

const atlas = join(src, "renderer", "assets", "spritesheet.webp")
if (existsSync(atlas)) {
  await copy(atlas, join(out, "renderer", "assets", "spritesheet.webp"))
  console.log("copied spritesheet")
} else {
  console.log("no spritesheet yet — the pet will use its emoji face")
}

const bridge = join(src, "observer", "uia", "bridge.ps1")
await copy(bridge, join(out, "observer", "uia", "bridge.ps1"))

console.log("copied renderer, quota and uia assets to", out)
