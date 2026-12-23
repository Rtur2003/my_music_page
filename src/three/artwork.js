import { CanvasTexture, SRGBColorSpace, TextureLoader } from 'three';

const INK = '#17171a';
const PAPER = '#e9e8e4';

const image = (src) => new Promise((resolve) => {
  const element = new Image();
  element.onload = () => resolve(element);
  element.onerror = () => resolve(null);
  element.src = src;
});

// Text set around the rim of the label, reading clockwise from the left.
function around(ctx, text, radius, middle) {
  const width = [...text].reduce((sum, letter) => sum + ctx.measureText(letter).width, 0);
  let angle = middle - width / radius / 2;
  for (const letter of text) {
    const step = ctx.measureText(letter).width / radius;
    ctx.save();
    ctx.rotate(angle + step / 2);
    ctx.fillText(letter, 0, -radius);
    ctx.restore();
    angle += step;
  }
}

function fitted(ctx, text, width, size, weight) {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px Archivo, sans-serif`;
    px -= 2;
  } while (ctx.measureText(text).width > width && px > 20);
}

// The white label, set from the release that is on the deck.
export async function labelTexture({ title, year, kind, tracks }) {
  const [mark] = await Promise.all([
    image('/assets/images/logo-mark-224.webp'),
    document.fonts?.load('700 40px Archivo', title).catch(() => {}),
  ]);
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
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
  around(ctx, 'DÜZCE, TÜRKİYE', -462, Math.PI);
  ctx.globalAlpha = 1;

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}

const loader = new TextureLoader().setCrossOrigin('anonymous');
export const coverTexture = (src) => new Promise((resolve, reject) => {
  loader.load(src, (texture) => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    resolve(texture);
  }, undefined, reject);
});

// Baked occlusion. Missing shading is only a little less depth, so a failure is not an error.
export const shadeTexture = (src) => new Promise((resolve) => {
  loader.load(src, (texture) => {
    texture.flipY = false;
    texture.channel = 1;
    resolve(texture);
  }, undefined, () => resolve(null));
});
