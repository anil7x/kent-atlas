import {footprintIndex} from './footprints.js';

export function buildingDetailClearance(bounds,buildings,bridges,surface,roads) {
  const [west,south,east,north]=bounds;
  const structures=footprintIndex(42);
  for(const building of buildings) structures.add(building.rings,{low:building.base,high:building.roof,building});

  // Use the same bridge geometry that is rendered, including known spans, towers and rails.
  for(const mesh of bridges.children) {
    const positions=mesh.geometry.getAttribute('position').array;
    for(let i=0;i<positions.length;i+=9) {
      const floor=[0,3,6].map(offset=>[positions[i+offset],-positions[i+offset+2]]);
      const y0=positions[i+1],y1=positions[i+4],y2=positions[i+7];
      structures.add([floor],{low:Math.min(y0,y1,y2),high:Math.max(y0,y1,y2)});
    }
  }

  return (points,low,high,source)=>{
    if(points.some(([x,y])=>x<west||x>east||y<south||y>north)) return false;
    if(structures.near(points).some(({value:item})=>
      item.building!==source&&item.low<high+.035&&item.high>low-.035)) return false;
    return low>Math.max(...points.map(surface.sample))+4.8||!roads.occupies(points);
  };
}
