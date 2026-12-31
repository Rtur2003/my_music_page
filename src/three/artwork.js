import { CanvasTexture, SRGBColorSpace, Texture, TextureLoader } from 'three';

const INK = '#17171a';
const PAPER = '#e9e8e4';

const image = (src) => new Promise((resolve) => {
  const element = new Image();
  element.crossOrigin = 'anonymous';
  element.onload = () => resolve(element);
  element.onerror = () => resolve(null);
  element.src = src;
});

// A fetched picture is decoded on another thread. A picture element would be decoded in the
// frame that first draws it, which is just when a sleeve moves.
export async function picture(src) {
  try {
    const response = await fetch(src);
    if (response.ok) return await createImageBitmap(await response.blob());
  } catch {
    // Old browser, or a host that only allows picture elements.
  }
  return image(src);
}

// Text set around the rim of the label. A negative radius sets it along the lower edge.
function around(ctx, text, radius, middle) {
  const letters = [...text].map((letter) => [letter, ctx.measureText(letter).width / radius]);
  let angle = middle - letters.reduce((sum, [, step]) => sum + step, 0) / 2;
  for (const [letter, step] of letters) {
    ctx.save();
    ctx.rotate(angle + step / 2);
    ctx.fillText(letter, 0, -radius);
    ctx.restore();
    angle += step;
  }
}

function fitted(ctx, text, width, size, weight) {
  const set = (px) => { ctx.font = `${weight} ${px}px Archivo, sans-serif`; };
  set(size);
  const tooWide = ctx.measureText(text).width / width;
  if (tooWide > 1) set(Math.max(Math.floor(size / tooWide), 20));
}

// The white label, set from the release that is on the deck.
export async function labelTexture({ title, year, kind, tracks }, pixels = 1024) {
  const [mark] = await Promise.all([
    image('/assets/images/logo-mark-224.webp'),
    document.fonts?.load('700 40px Archivo', title).catch(() => {}),
  ]);
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  const ctx = canvas.getContext('2d');
  ctx.scale(pixels / size, pixels / size);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.lineWidth = 2;
  for (const radius of [494, 160]) {
    ctx.globalAlpha = radius === 494 ? 0.55 : 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (mark) {
    const height = 196;
    const width = (height * mark.width) / mark.height;
    // High on the label, so the spindle does not stand in front of it.
    ctx.drawImage(mark, -width / 2, -462, width, height);
  }
  ctx.font = '700 40px Archivo, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('33⅓', -436, -30);
  ctx.fillText('RPM', -436, 14);
  ctx.textAlign = 'right';
  ctx.fillText('STEREO', 436, -30);
  ctx.fillText(String(year ?? ''), 436, 14);
  ctx.textAlign = 'center';
  fitted(ctx, title, 700, 84, 800);
  ctx.fillText(title, 0, 222);
  ctx.font = '600 40px Archivo, sans-serif';
  ctx.fillText('Hasan Arthur Altuntaş', 0, 294);
  ctx.font = '600 29px Archivo, sans-serif';
  ctx.fillText([kind, tracks].filter(Boolean).join(' · '), 0, 346);
  ctx.globalAlpha = 0.75;
  ctx.font = '500 19px Archivo, sans-serif';
  around(ctx, 'DÜZCE, TÜRKİYE', -462, 0);
  ctx.globalAlpha = 1;

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}

// A line scratched into the run-out, `arc` radians long at `radius` (scene units).
// Letters are stamped one by one, so none of them stands quite straight.
export async function etchTexture(text, { inner, outer, arc }) {
  await document.fonts?.load('500 40px Archivo', text).catch(() => {});
  const canvas = document.createElement('canvas');
  const scale = 2048 / (arc * (inner + outer) / 2);
  canvas.width = 2048;
  canvas.height = Math.round((outer - inner) * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.filter = 'blur(0.6px)';
  const measure = (size) => {
    ctx.font = `420 ${canvas.height * 0.76 * size}px Archivo, sans-serif`;
    return [...text].map((letter) => ctx.measureText(letter).width + canvas.height * 0.1 * size);
  };
  // A long line is set smaller, so that its ends are not cut off.
  const full = measure(1).reduce((sum, width) => sum + width, 0);
  const widths = measure(Math.min(1, (canvas.width * 0.96) / full));
  let x = (canvas.width - widths.reduce((sum, width) => sum + width, 0)) / 2;
  [...text].forEach((letter, i) => {
    const wave = Math.sin(i * 12.9898) * 43758.5453;
    const off = (wave - Math.floor(wave) - 0.5) * 2;
    ctx.save();
    ctx.translate(x + widths[i] / 2, canvas.height * (0.5 + off * 0.025));
    ctx.rotate(off * 0.035);
    ctx.fillText(letter, 0, 0);
    ctx.restore();
    x += widths[i];
  });
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

// Stored top row first, because not every browser can turn a decoded picture over.
export async function coverTexture(src) {
  const art = await picture(src);
  if (!art) throw new Error('cover not loaded');
  const texture = new Texture(art);
  texture.flipY = false;
  texture.repeat.y = -1;
  texture.offset.y = 1;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  texture.addEventListener('dispose', () => art.close?.());
  return texture;
}

const loader = new TextureLoader();

// Baked occlusion. Missing shading is only a little less depth, so a failure is not an error.
export const shadeTexture = (src) => new Promise((resolve) => {
  loader.load(src, (texture) => {
    texture.flipY = false;
    texture.channel = 1;
    resolve(texture);
  }, undefined, () => resolve(null));
});
