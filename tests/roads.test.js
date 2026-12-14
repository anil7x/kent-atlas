import test from 'node:test';
import assert from 'node:assert/strict';
import {Color} from 'three';
import * as roads from '../src/roads.js';
import {terrainSurface} from '../src/terrain.js';

const surface=terrainSurface({width:300,depth:240,terrain:{columns:2,rows:2,min:0,values:[0,0,0,0]}});
const colors={road:new Color('#555555'),walk:new Color('#999999'),water:new Color('#779ab2')};
function collect(features,options) {
  const layout=roads.prepareRoadLayout(features,options);
  const triangles=[], markings=[];
  roads.ribbonSurface(features,surface,{triangle:(a,b,c,color)=>triangles.push({points:[a,b,c],color})},colors,false,0,layout);
  roads.roadDetails(features,surface,{triangle:(a,b,c)=>markings.push([a,b,c])},true,layout);
  return {layout,triangles,markings};
}
const road=(a,b,metadata={})=>({segment:[a,b],kind:'motorway',...metadata});
const area=([a,b,c])=>Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))/2;
const box=(x,y,width,depth)=>[[x,y],[x+width,y],[x+width,y+depth],[x,y+depth],[x,y]];
const centroid=points=>[0,2].map(axis=>points.reduce((sum,point)=>sum+point[axis],0)/3);

test('parallel carriageways keep their median open and use mapped width and lanes',()=>{
  const input=[road([-60,-4],[60,-4],{oneway:true}),road([60,4],[-60,4],{oneway:true,width:7,lanes:2})];
  const {layout,triangles}=collect(input);
  assert.equal(layout.sections.find(item=>item.road.lanes===2).width,7);
  assert.ok(layout.sections.find(item=>!item.road.lanes).width<8);
  assert.ok(triangles.every(({points})=>points.every(point=>point[2]>.2)||points.every(point=>point[2]<-.2)));
});

test('a same-grade junction emits one asphalt plane and reserves a marking-free crossing',()=>{
  const horizontal=road([-40,0],[40,0],{kind:'primary',width:8,lanes:2});
  const vertical=road([0,-40],[0,40],{kind:'primary',width:8,lanes:2});
  const {layout,triangles,markings}=collect([horizontal,vertical,{...horizontal,segment:horizontal.segment.toReversed()}]);
  assert.equal(layout.sections.length,2);
  assert.ok(Math.abs(triangles.reduce((sum,triangle)=>sum+area(triangle.points),0)-(2*80*8-8*8))<.01);
  assert.ok(markings.length>0);
  assert.ok(markings.every(points=>centroid(points).some(axis=>Math.abs(axis)>=4)));
});

test('ground buildings reserve their footprint and tunnel ways stay below the outdoor scene',()=>{
  const {layout,triangles,markings}=collect([
    road([-40,0],[40,0],{kind:'primary',width:8}),
    road([-40,20],[40,20],{tunnel:true}),
  ],{buildings:[{rings:[box(-5,-8,10,16)]}]});
  assert.equal(layout.sections.length,1);
  assert.ok(Math.abs(triangles.reduce((sum,triangle)=>sum+area(triangle.points),0)-70*8)<.01);
  assert.ok(markings.every(points=>Math.abs(centroid(points)[0])>=5));
});

test('lane dashes keep the same station across a split straight road',()=>{
  const profile={kind:'secondary',width:7,lanes:2};
  function interior(segments) {
    const {markings}=collect(segments);
    return markings.filter(points=>points.every(point=>Math.abs(point[2])<.3))
      .reduce((sum,points)=>sum+area(points),0);
  }
  const total=interior([road([-31,0],[36,0],profile)]);
  const split=interior([road([-31,0],[-3,0],profile),road([36,0],[-3,0],profile)]);
  assert.ok(total>0);
  assert.ok(Math.abs(total-split)<.01);
});
