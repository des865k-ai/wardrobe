// Coordinates are in the 400 × 900 fitting stage, sampled at 2× resolution.
const scale = 2;
const width = 400 * scale;
const height = 900 * scale;

function spans(pixels, y, fabric) {
  const runs = [];
  for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4;
    const visible = fabric ? pixels[p + 3] > 150 :
      pixels[p + 3] > 100 && Math.min(pixels[p], pixels[p + 1], pixels[p + 2]) < 235;
    if (!visible) continue;
    const last = runs.at(-1);
    if (!last || x - last[1] > 3) runs.push([x, x]);
    else last[1] = x;
  }
  return runs.filter(([l, r]) => r - l >= 5 * scale);
}

export function constrainSpan([left, right], [start, end], weight = 1) {
  // Do not expand the body to fill loose clothes or follow a detached layer.
  const overlap = Math.min(right, end) - Math.max(left, start);
  if (overlap < (right - left) * .45) return [left, right];
  return [
    Math.round(left + Math.max(0, start + scale - left) * weight),
    Math.round(right - Math.max(0, right - end + scale) * weight),
  ];
}

function squeeze(row, body, cloth, weight) {
  const [left, right] = body;
  const [a, b] = constrainSpan(body, cloth, weight);
  if (b <= a || (a === left && b === right)) return;
  // Move the boundary and its antialiasing together. The flat studio background
  // at either side fills the narrow strip vacated by the figure.
  const original = row.slice();
  for (let x = left - 2; x <= right + 2; x++) {
    const from = x < a ? Math.max(left - 3, left + x - a) :
      x > b ? Math.min(right + 3, right + x - b) :
      left + (x - a) * (right - left) / (b - a);
    const i = Math.floor(from);
    for (let channel = 0; channel < 4; channel++) {
      row[x * 4 + channel] = original[i * 4 + channel] * (1 - (from - i)) +
        original[(i + 1) * 4 + channel] * (from - i);
    }
  }
}

export function adapt(pixels, mask, lower) {
  const rows = [];
  const start = (lower ? 355 : 185) * scale;
  const stop = (lower ? 845 : 530) * scale;
  for (let y = start; y < stop; y++) {
    const runs = spans(mask, y, true);
    if (runs.length && runs.at(-1)[1] - runs[0][0] > 85 * scale) rows[y] = runs;
  }
  const first = rows.findIndex(Boolean);
  const last = rows.length - 1;
  if (first < 0 || last - first < 35 * scale) return;

  // Sample just inside the seams to ignore curved waistbands and uneven hems.
  for (let y = Math.max(start, first - 25 * scale); y <= Math.min(stop, last + 16 * scale); y++) {
    const cloth = rows[Math.max(first + 8 * scale, Math.min(last - 9 * scale, y))];
    if (!cloth) continue;
    const weight = Math.min(1, 1 + (y - first) / (25 * scale), 1 + (last - y) / (16 * scale));
    const row = pixels.subarray(y * width * 4, (y + 1) * width * 4);
    const parts = spans(pixels, y, false);
    for (const [left, right] of parts) {
      if (left < 4 || right >= width - 4) continue;
      const center = (left + right) / 2 / scale;
      // Leave hands outside the hip region. Ignore the collar and exposed arms.
      if (lower && (center < 115 || center > 295)) continue;
      if (!lower && (center < 135 || center > 275) && y > 300 * scale) continue;
      const bands = cloth.filter(([a, b]) => b >= left && a <= right);
      if (!bands.length) continue;
      squeeze(row, [left, right], [bands[0][0], bands.at(-1)[1]], weight);
      // Only the inseam can open a gap. A curved waist also has two
      // separate bands, but the exposed area above it is the abdomen.
      if (lower && y > first + 55 * scale && bands.length === 2 &&
          left < 180 * scale && right > 225 * scale) {
        const [a, b] = bands;
        if (a[1] < 225 * scale && b[0] > 180 * scale && b[0] - a[1] > 2 * scale) {
          for (let x = a[1] - 1; x <= b[0] + 1; x++) row.set(row.subarray(8, 12), x * 4);
        }
      }
    }
  }
}

function surface() {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: true });
}

export function fitPortrait(front, garments) {
  const ctx = surface();
  ctx.drawImage(front, -100 * scale, 0, 600 * scale, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  const mask = surface();
  for (const { image, x, y, w, h, lower } of garments) {
    mask.clearRect(0, 0, width, height);
    mask.drawImage(image, x * scale, y * scale, w * scale, h * scale);
    adapt(pixels.data, mask.getImageData(0, 0, width, height).data, lower);
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx.canvas.toDataURL("image/png");
}
