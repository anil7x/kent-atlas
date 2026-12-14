import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping,SRGBColorSpace} from 'three';

// One repeat is 1.28 m square: four stretchers across and sixteen courses high.
export function masonryTexture() {
  const size=256,data=new Uint8Array(size*size*4);
  function noise(x,y) {
    let h=Math.imul(x+73,1597334677)^Math.imul(y+29,3812015801);
    h=Math.imul(h^(h>>>16),2246822507);
    return ((h^(h>>>13))>>>0)/4294967296;
  }
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const course=y>>4,offset=(x+(course%2)*32)%size,edge=offset%64;
    const grain=noise(x,y)*8,variation=noise(offset>>6,course)*25;
    const joint=edge<2||y%16<2,lip=edge===2||y%16===2;
    const tone=joint?grain:variation+grain+(lip?-14:0);
    const i=4*(y*size+x);
    data[i]=(joint?165:137)+tone;
    data[i+1]=(joint?156:96)+tone;
    data[i+2]=(joint?144:73)+tone;
    data[i+3]=255;
  }
  const map=new DataTexture(data,size,size);
  map.wrapS=map.wrapT=RepeatWrapping;
  map.magFilter=LinearFilter;map.minFilter=LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.colorSpace=SRGBColorSpace;map.needsUpdate=true;
  return map;
}
