const between=(a,b,t)=>a+(b-a)*t;
export const mix=(a,b,t)=>a.map((value,i)=>between(value,b[i],t));
export const close=points=>[...points,points[0]];

export function divisions(count,rng) {
  const stops=[0];
  for(let i=0;i<count;i++) stops.push(stops.at(-1)+.58+rng()*.84);
  return stops.map(stop=>stop/stops.at(-1));
}

export function quadPoint([a,b,c,d],u,v) {
  return mix(mix(a,b,u),mix(d,c,u),v);
}

export function lot(block,x0,y0,x1,y1,corner=0) {
  const corners=corner?
    [[x0,y0],[x1-corner,y0],[x1,y0+corner],[x1,y1],[x0,y1]]:
    [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  return close(corners.map(([u,v])=>quadPoint(block,u,v)));
}
