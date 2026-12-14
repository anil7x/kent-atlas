export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const vertex = ([x,north], y) => [x,y,-north];
export const turn = (a,b,p) => (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);

function clipEdge(polygon, a, b) {
  const result=[];
  let previous=polygon.at(-1), lastSide=turn(a,b,previous);
  for (const point of polygon) {
    const side=turn(a,b,point);
    if ((side>=0)!==(lastSide>=0)) {
      const t=lastSide/(lastSide-side);
      result.push([previous[0]+t*(point[0]-previous[0]),previous[1]+t*(point[1]-previous[1])]);
    }
    if (side>=0) result.push(point);
    previous=point;
    lastSide=side;
  }
  return result;
}

export function terrainAtSeaLevel(data, ocean) {
  const {width,depth,terrain}=data;
  const {columns,rows}=terrain;
  const values=terrain.values.map((height,index)=>{
    const x=width*(index%columns/(columns-1)-.5);
    const north=depth*(Math.floor(index/columns)/(rows-1)-.5);
    // Map polygons are clipped to the selection, so test its edge just inside the cut.
    const inside=[clamp(x,-width/2+.025,width/2-.025),clamp(north,-depth/2+.025,depth/2-.025)];
    return ocean(inside)?-.4:height;
  });
  return {...data,terrain:{...terrain,values,min:Math.min(...values),max:Math.max(...values)}};
}

export function terrainWithoutSpikes(data) {
  const {width,depth,terrain}=data;
  const {columns,rows,values}=terrain;
  if(columns<3||rows<3) return data;
  const threshold=Math.max(35,Math.hypot(width/(columns-1),depth/(rows-1)));
  let corrected;

  for(let y=0;y<rows;y++) for(let x=0;x<columns;x++) {
    const index=y*columns+x,height=values[index];
    const cardinal=[];
    if(x>0) cardinal.push(values[index-1]);
    if(x+1<columns) cardinal.push(values[index+1]);
    if(y>0) cardinal.push(values[index-columns]);
    if(y+1<rows) cardinal.push(values[index+columns]);
    if(cardinal.filter(value=>Math.abs(height-value)<=threshold).length>=Math.min(3,cardinal.length)) continue;

    const neighbors=[];
    for(let j=Math.max(0,y-2);j<=Math.min(rows-1,y+2);j++) {
      for(let i=Math.max(0,x-2);i<=Math.min(columns-1,x+2);i++) {
        if(i!==x||j!==y) neighbors.push(values[j*columns+i]);
      }
    }
    neighbors.sort((a,b)=>a-b);
    const lower=neighbors[Math.floor(neighbors.length*.25)];
    const upper=neighbors[Math.floor(neighbors.length*.75)];
    const range=threshold+2*(upper-lower);
    // A scene datum comes from the terrain. Don't let a single raster artifact set it.
    if(height<lower-range||height>upper+range) {
      corrected??=[...values];
      const mid=Math.floor(neighbors.length/2);
      corrected[index]=neighbors.length%2?neighbors[mid]:(neighbors[mid-1]+neighbors[mid])/2;
    }
  }

  return corrected?{...data,terrain:{...terrain,values:corrected,min:Math.min(...corrected),max:Math.max(...corrected)}}:data;
}

export function terrainSurface(data) {
  const {width,depth,terrain:{columns,rows,values,min}}=data;
  const dx=width/(columns-1), dn=depth/(rows-1);
  const point=(i,j)=>[i*dx-width/2,j*dn-depth/2];
  const heights=(i,j)=>values[j*columns+i]-min;
  const local=([x,n])=>[(x+width/2)/dx,(n+depth/2)/dn];

  function sample(p) {
    const [u,v]=local(p);
    const i=clamp(Math.floor(u),0,columns-2), j=clamp(Math.floor(v),0,rows-2);
    const a=clamp(u-i,0,1), b=clamp(v-j,0,1);
    const ll=heights(i,j), ur=heights(i+1,j+1);
    // Same diagonal and vertex heights as the displayed terrain mesh.
    return a>=b ? ll*(1-a)+heights(i+1,j)*(a-b)+ur*b : ll*(1-b)+ur*a+heights(i,j+1)*(b-a);
  }

  function drape(polygon, emit) {
    const cells=polygon.map(local);
    const i0=clamp(Math.floor(Math.min(...cells.map(p=>p[0]))),0,columns-2);
    const j0=clamp(Math.floor(Math.min(...cells.map(p=>p[1]))),0,rows-2);
    const i1=clamp(Math.floor(Math.max(...cells.map(p=>p[0]))),0,columns-2);
    const j1=clamp(Math.floor(Math.max(...cells.map(p=>p[1]))),0,rows-2);
    for (let j=j0;j<=j1;j++) for (let i=i0;i<=i1;i++) {
      const a=point(i,j), b=point(i+1,j), c=point(i,j+1), d=point(i+1,j+1);
      for (const [p,q,r] of [[a,b,d],[a,d,c]]) {
        let clipped=polygon;
        for (const [left,right] of [[p,q],[q,r],[r,p]]) {
          clipped=clipEdge(clipped,left,right);
          if (clipped.length<3) break;
        }
        for (let k=2;k<clipped.length;k++) {
          const [a,b,c]=[clipped[0],clipped[k-1],clipped[k]];
          const winding=turn(a,b,c);
          if (Math.abs(winding)>1e-7) emit(a,winding>0?b:c,winding>0?c:b);
        }
      }
    }
  }
  function edgeProfile(a,b) {
    const [u,v]=local(a), [x,y]=local(b);
    const crossings=[0,1];
    for (const [start,end] of [[u,x],[v,y],[u-v,x-y]]) {
      for (let k=Math.floor(Math.min(start,end))+1;k<Math.max(start,end);k++) {
        const t=(k-start)/(end-start);
        if(t>1e-8&&t<1-1e-8) crossings.push(t);
      }
    }
    crossings.sort((a,b)=>a-b);
    return crossings.filter((t,i)=>!i||t-crossings[i-1]>1e-8).map(t=>{
      const p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      return {point:p,height:sample(p)};
    });
  }
  return {point,sample,drape,heights,edgeProfile};
}
