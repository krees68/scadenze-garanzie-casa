// Genera le sorgenti in assets/ per @capacitor/assets e la feature graphic Play Store (1024x500).
// Input: assets/source/icona 512x512.jpeg (icona) e assets/source/1042 x 500.jpeg (feature graphic).
// Uso: npm run assets   (genera sorgenti + risorse Android)
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'assets/source/icona 512x512.jpeg');
const feat = path.join(root, 'assets/source/1042 x 500.jpeg');
const BG = '#0F172A';

// Maschera con bordi sfumati: fonde il riquadro dell'artwork con lo sfondo piatto #0F172A (niente "cuciture")
function featherMask(size) {
  const inset = Math.round(size * 0.1); const blur = Math.round(size * 0.045);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><defs><filter id="b"><feGaussianBlur stdDeviation="${blur}"/></filter></defs>
    <rect width="${size}" height="${size}" fill="black"/><rect x="${inset}" y="${inset}" width="${size - 2 * inset}" height="${size - 2 * inset}" fill="white" filter="url(#b)"/></svg>`);
}

// Solo il disegno (casa + calendario + sigillo), ritagliato dal centro dell'icona originale, con bordi sfumati su trasparente
async function artwork(size) {
  const side = Math.round(2048 * 0.70); const left = Math.round((2048 - side) / 2); const top = Math.round(2048 * 0.52 - side / 2);
  const art = await sharp(src).extract({ left, top, width: side, height: side }).resize(size, size).removeAlpha().toBuffer();
  const { data, info } = await sharp(featherMask(size)).raw().toBuffer({ resolveWithObject: true });
  const alpha = Buffer.alloc(size * size);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * info.channels]; // canale rosso = valore della maschera
  return sharp(art).joinChannel(alpha, { raw: { width: size, height: size, channels: 1 } }).png().toBuffer();
}

(async () => {
  const out = path.join(root, 'assets'); fs.mkdirSync(out, { recursive: true });
  // Icona legacy / Play Store: artwork originale a pieno formato
  await sharp(src).resize(1024, 1024).png().toFile(path.join(out, 'icon-only.png'));
  // Icona adattiva: primo piano trasparente + sfondo tinta unita
  await sharp(await artwork(1024)).png().toFile(path.join(out, 'icon-foreground.png'));
  await sharp({ create: { width: 1024, height: 1024, channels: 3, background: BG } }).png().toFile(path.join(out, 'icon-background.png'));
  // Splash: sfondo #0F172A + artwork centrato (~34% del lato)
  const art = await sharp(await artwork(1024)).resize(940, 940).toBuffer();
  const splash = await sharp({ create: { width: 2732, height: 2732, channels: 3, background: BG } }).composite([{ input: art, gravity: 'center' }]).png().toBuffer();
  fs.writeFileSync(path.join(out, 'splash.png'), splash); fs.writeFileSync(path.join(out, 'splash-dark.png'), splash);
  // Feature graphic Play Console: esattamente 1024x500 (fuori da www/, non finisce nel bundle)
  fs.mkdirSync(path.join(root, 'store-assets'), { recursive: true });
  await sharp(feat).resize(1024, 500, { fit: 'fill' }).png().toFile(path.join(root, 'store-assets/feature-graphic.png'));
  console.log('OK sorgenti asset + store-assets/feature-graphic.png (1024x500)');
})().catch((e) => { console.error(e); process.exit(1); });
