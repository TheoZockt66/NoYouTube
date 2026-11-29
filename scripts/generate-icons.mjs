import fs from 'node:fs/promises'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'

await fs.mkdir(new URL('../public/icons/', import.meta.url), { recursive: true })
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
    await sharp(fileURLToPath(new URL('../public/icon.svg', import.meta.url)))
        .resize(size, size).png().toFile(fileURLToPath(new URL('../public/icons/' + name, import.meta.url)))
}
