import {Box3,CylinderGeometry,Group,MathUtils,Mesh,MeshStandardMaterial,SphereGeometry,TorusGeometry,Vector3} from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {VERSION} from './version.js';
import {BUILDING_SHAPES,validateModelRecipe} from './modelRecipe.js';
import {architecturalProp} from './architecturalProp.js';

const finishes={matte:{roughness:.58},metal:{roughness:.29,metalness:.62},wood:{roughness:.74},
  glass:{roughness:.12,transparent:true,opacity:.42,depthWrite:false},
  rubber:{roughness:.96},ceramic:{roughness:.22}};

function closeSmallAssemblyGaps(model) {
  const parts=model.children.map(mesh=>({mesh,bounds:new Box3().setFromObject(mesh,true)}));
  parts.sort((a,b)=>a.bounds.min.y-b.bounds.min.y);
  const height=Math.max(...parts.map(part=>part.bounds.max.y))-parts[0].bounds.min.y;
  const tolerance=Math.min(.05,height*.09);
  for(const [index,part] of parts.entries()) {
    const {bounds,mesh}=part;
    const supports=parts.slice(0,index).filter(({bounds:lower})=>
      lower.max.y<=bounds.min.y+1e-6&&lower.max.y>=bounds.min.y-tolerance&&
      lower.min.x<bounds.max.x&&lower.max.x>bounds.min.x&&
      lower.min.z<bounds.max.z&&lower.max.z>bounds.min.z);
    if(!supports.length) continue;
    const top=Math.max(...supports.map(support=>support.bounds.max.y));
    const offset=top-bounds.min.y;
    mesh.position.y+=offset;
    bounds.min.y+=offset;
    bounds.max.y+=offset;
  }
}

export function makeDescribedProp(recipe) {
  const {title,dimensions,parts,baseAnchored}=validateModelRecipe(recipe);
  const model=new Group(), shapes={
    box:([w,h,d])=>new RoundedBoxGeometry(w,h,d,3,Math.min(w,h,d)*.055), sphere:()=>new SphereGeometry(.5,28,18),
    cylinder:()=>new CylinderGeometry(.5,.5,1,32), cone:()=>new CylinderGeometry(0,.5,1,32),
    ring:()=>new TorusGeometry(.4,.1,12,40).rotateX(-Math.PI/2).scale(1,5,1),
  };
  model.name=title;
  model.userData={release:VERSION,kind:'prompt',unit:'metre'};
  for(const part of parts) {
    const {shape,size,position,rotation,color,label}=part;
    const building=BUILDING_SHAPES.includes(shape);
    const mesh=building?architecturalProp(part):new Mesh(shapes[shape](size),new MeshStandardMaterial({color,...finishes[part.finish??'matte']}));
    mesh.name=label||shape;
    if(!building&&shape!=='box') mesh.scale.set(...size);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation.map(MathUtils.degToRad));
    if(baseAnchored) mesh.position.y+=position[1]-new Box3().setFromObject(mesh,true).min.y;
    model.add(mesh);
  }
  if(baseAnchored) closeSmallAssemblyGaps(model);
  const bounds=new Box3().setFromObject(model,true),center=bounds.getCenter(new Vector3());
  const origin=new Vector3(center.x,bounds.min.y,center.z);
  for(const part of model.children) part.position.sub(origin);
  const span=bounds.getSize(new Vector3()).toArray();
  model.scale.set(...dimensions.map((dimension,axis)=>dimension?dimension/span[axis]:1));
  return model;
}
