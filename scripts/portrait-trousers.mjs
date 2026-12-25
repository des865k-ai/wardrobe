import sharp from "sharp";

// Map one generated trousers layer to landmarks measured on the 400 × 900 stage.
// Work in the visible bounds so transparent margins do not move the anchors.
export async function portraitTrousers(bytes, bounds, profile, ends = {}) {
  const { data, info } = await sharp(bytes).extract(bounds).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const waist = ends.waist ?? profile.waist;
  const hem = ends.hem ?? profile.hem;
  if (![waist, hem].every(Number.isFinite) || waist >= profile.fork || hem <= profile.fork || waist < 0 || hem > 900)
    throw new Error("Invalid trouser landmarks");

  function span(y, start, end) {
    let lo = end, hi = start - 1;
    for (let x = start; x < end; x++) {
      if (data[(Math.floor(y) * width + x) * 4 + 3] < 128) continue;
      lo = Math.min(lo, x);
      hi = x;
    }
    return [lo, hi];
  }
  const mid = Math.floor(width / 2);
  function legs(y) {
    const row = Math.min(height - 1, Math.floor(y));
    // Locate the gap nearest the central seam, including slightly asymmetric poses.
    for (let dx = 0; dx < width * .15; dx++) {
      for (const x of [mid - dx, mid + dx]) {
        if (data[(row * width + x) * 4 + 3] >= 64) continue;
        const a = span(row, 0, x), b = span(row, x, width);
        if (a[1]-a[0] > width*.10 && b[1]-b[0] > width*.10 && b[0]-a[1] > width*.015) return [a,b];
        return null;
      }
    }
    return null;
  }
  let fork = Math.floor(height * .15);
  while (fork < height * .60 && !legs(fork)) fork++;
  if (fork >= height * .60 || !legs(height * .8)) return null;
  const scale = profile.hipWidth / width;
  const basic = [scale, profile.center - width * scale / 2];
  const sourceY = y => y < profile.fork
    ? (y-waist)/(profile.fork-waist)*fork
    : fork + (y-profile.fork)/(hem-profile.fork)*(height-fork);
  const controls = [[waist, basic, basic], [profile.fork, basic, basic]];
  for (const [y, ...legBounds] of profile.legs) {
    if (y <= profile.fork || y >= hem) continue;
    const pair = legs(sourceY(y));
    if (!pair) continue;
    controls.push([y, ...pair.map(([lo, hi], side) => {
      const left = legBounds[side*2], right = legBounds[side*2+1];
      const s = Math.max(scale, (right-left+3)/(hi-lo+1));
      return [s, (left+right-s*(lo+hi))/2];
    })]);
  }
  controls.push([hem, ...controls.at(-1).slice(1)]);
  const density = 3, left = Math.floor(profile.center-profile.hipWidth*.75);
  const w = Math.ceil(profile.hipWidth*1.5*density), h = Math.round((hem-waist)*density);
  const out = Buffer.alloc(w*h*4);
  let band = 0;
  for (let row=0; row<h; row++) {
    const y=waist+(row+.5)/density;
    while (controls[band+1][0]<y) band++;
    const a=controls[band], b=controls[band+1], t=(y-a[0])/(b[0]-a[0]);
    const sy=Math.min(height-1,Math.floor(sourceY(y)));
    const pair = y > profile.fork ? legs(sy) : null;
    const split = pair ? (pair[0][1]+pair[1][0])/2 : mid;
    for (let side=0; side<2; side++) {
      const [s,offset]=a[side+1].map((v,j)=>v+(b[side+1][j]-v)*t);
      for(let col=0;col<w;col++){
        const x=Math.floor((left+(col+.5)/density-offset)/s);
        if(x<0 || x>=width || (side===0 ? x>=split : x<split)) continue;
        const src=(sy*width+x)*4, dst=(row*w+col)*4;
        if(data[src+3]>out[dst+3]) out.writeUInt32LE(data.readUInt32LE(src),dst);
      }
    }
  }
  return {bytes:await sharp(out,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),
    box:{width:w,height:h},placement:[left+w/density/2,waist,hem-waist]};
}
