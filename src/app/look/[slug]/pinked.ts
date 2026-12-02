/** Pinking-shears outline as a clip-path, for a box of the given aspect ratio (width / height). */
const pinkedCache = new Map<string, string>();

export function pinked(aspect: number, teeth: number) {
  const key = `${aspect}:${teeth}`;
  const hit = pinkedCache.get(key);
  if (hit) return hit;
  const W = 100;
  const H = W / aspect;
  const tx = W / teeth;
  const ny = Math.max(2, Math.round(H / tx));
  const ty = H / ny;
  const d = Math.min(tx, ty) / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < teeth; i++) pts.push([i * tx, d], [i * tx + tx / 2, 0]);
  for (let i = 0; i < ny; i++) pts.push([W - d, i * ty], [W, i * ty + ty / 2]);
  for (let i = teeth; i > 0; i--) pts.push([i * tx, H - d], [i * tx - tx / 2, H]);
  for (let i = ny; i > 0; i--) pts.push([d, i * ty], [0, i * ty - ty / 2]);
  const poly = `polygon(${pts.map(([x, y]) => `${((x / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`).join(",")})`;
  pinkedCache.set(key, poly);
  return poly;
}
