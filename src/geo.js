export const EARTH = 6371008.8;
export const LIMIT = 85.05112878;
export const SAMPLE = [28.9688, 41.0045, 28.9976, 41.029];
export const BRIDGE_SAMPLE = [29.0268,41.0385,29.0438,41.0528];
export const MINARET_SAMPLE = [28.9755,41.00455,28.9777,41.00625];
export const MAX_AREA = 25;
export const OVERVIEW_WARNING = 'Geniş alan genel harita çözünürlüğüyle oluşturuldu. Bina verisi bu ölçekte sınırlı olabilir.';
const RAD = Math.PI / 180;

export function areaKm2([west, south, east, north]) {
  return (EARTH ** 2 * (east - west) * RAD * (Math.sin(north * RAD) - Math.sin(south * RAD))) / 1e6;
}

export function frame([west, south, east, north]) {
  const longitude = (west + east) / 2;
  const latitude = (south + north) / 2;
  const mLon = EARTH * RAD * Math.cos(latitude * RAD);
  const mLat = EARTH * RAD;
  return { longitude, latitude, width: (east - west) * mLon, depth: (north - south) * mLat,
    xy: ([lon, lat]) => [(lon - longitude) * mLon, (lat - latitude) * mLat] };
}

export function normalizeBounds(a, b) {
  const clamp = ([x, y]) => [Math.max(-180, Math.min(180, x)), Math.max(-LIMIT, Math.min(LIMIT, y))];
  const [x, y] = clamp(a);
  const [u, v] = clamp(b);
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
}

export function validateBounds(bounds,maxArea=MAX_AREA) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) {
    throw new Error('Dört geçerli sınır koordinatı gerekli.');
  }
  const [w, s, e, n] = bounds;
  if (w < -180 || e > 180 || s < -LIMIT || n > LIMIT || w >= e || s >= n) {
    throw new Error('Harita içinde geçerli bir dikdörtgen seç.');
  }
  const { width, depth } = frame(bounds);
  if (width < 30 || depth < 30) throw new Error('Seçimin iki kenarı da en az 30 m olmalı.');
  if (areaKm2(bounds)>maxArea) throw new Error(`Bu planla en fazla ${maxArea} km² oluşturabilirsin.`);
  return bounds;
}

export function linkedBounds(value) {
  if (typeof value !== 'string' || value.length > 128) return null;
  const coordinates=value.split(',');
  if (coordinates.length!==4 || coordinates.some(value=>!value.trim())) return null;
  try { return validateBounds(coordinates.map(Number),Infinity); }
  catch { return null; }
}

export function tileXY(lon, lat, zoom) {
  const n = 2 ** zoom;
  const phi = Math.max(-LIMIT, Math.min(lat, LIMIT)) * RAD;
  const y = (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2;
  const inRange = value => Math.max(0, Math.min(n - 1e-8, value * n));
  return [inRange((lon + 180) / 360), inRange(y)];
}

export function tileBounds(x, y, zoom) {
  const n = 2 ** zoom;
  const lon = t => t / n * 360 - 180;
  const lat = t => Math.atan(Math.sinh(Math.PI * (1 - 2 * t / n))) / RAD;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

export function tilesFor(bounds, zoom, maxTiles=Infinity) {
  const [w, s, e, n] = bounds;
  const [x0, y0] = tileXY(w, n, zoom).map(Math.floor);
  const [x1, y1] = tileXY(e, s, zoom).map(Math.floor);
  const tiles = [];
  for (let x=x0; x<=x1; x++) for (let y=y0; y<=y1; y++) {
    tiles.push({x,y,zoom});
    if(tiles.length>=maxTiles) return tiles;
  }
  return tiles;
}

export function rectRing([w, s, e, n]) {
  return [[w,s],[e,s],[e,n],[w,n],[w,s]];
}

export function clipSegment(start, end, bounds) {
  const [w, s, e, n] = bounds;
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const sides = [[-dx,start[0]-w],[dx,e-start[0]],[-dy,start[1]-s],[dy,n-start[1]]];
  let low = 0, high = 1;
  for (const [p,q] of sides) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) low = Math.max(low, q / p);
    else high = Math.min(high, q / p);
    if (low >= high) return null;
  }
  return [[start[0]+low*dx,start[1]+low*dy],[start[0]+high*dx,start[1]+high*dy]];
}

export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [a,b] = ring[i], [c,d] = ring[j];
    if ((b > y) !== (d > y) && x < (c-a)*(y-b)/(d-b)+a) inside = !inside;
  }
  return inside;
}

export function containsPoint(point, polygon) {
  return pointInRing(point, polygon[0]) && !polygon.slice(1).some(ring => pointInRing(point, ring));
}
