import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeModel } from './model.js';
import { QUALITY } from './quality.js';
import {t} from './localization.js';
import {onPreferencesChanged,preferences} from './preferences.js';

export function createViewer(container) {
  const scene = new T.Scene();
  const renderer = new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:false,logarithmicDepthBuffer:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.02;
  const labelCanvas=()=>renderer.domElement.setAttribute('aria-label',t('Etkileşimli 3B arazi modeli'));
  labelCanvas();
  container.append(renderer.domElement);

  const camera = new T.PerspectiveCamera(42, 1, .1, 100000);
  const controls = new OrbitControls(camera,renderer.domElement);
  controls.enableDamping=preferences.motion;
  onPreferencesChanged((next,previous)=>{
    if(next.language!==previous.language) labelCanvas();
    controls.enableDamping=next.motion;
  });
  controls.dampingFactor=.13;
  controls.maxPolarAngle=Math.PI*.49;
  controls.addEventListener('change',()=>request());
  const sky=new T.HemisphereLight('#e7f0ff','#a5a9ac',1.9);
  scene.add(sky);
  const sun = new T.DirectionalLight('#fff7ea',3.0);
  sun.position.set(-.7,1.6,.95);
  scene.add(sun);
  let current, size = 10, targetHeight = 0, active=false, animation=0;

  function repaint() {
    animation=0;
    if (!active || !current) return;
    controls.update();
    renderer.render(scene,camera);
  }
  function request() {
    if (active && !animation) animation=requestAnimationFrame(repaint);
  }
  function resize() {
    const {clientWidth:w,clientHeight:h}=container;
    if (!w||!h) return;
    renderer.setSize(w,h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    request();
  }
  new ResizeObserver(resize).observe(container);

  function focus(top=false) {
    controls.target.set(0,targetHeight,0);
    if(!top&&current?.model.userData.generatedMap?.layout==='harbor') {
      const direction=new T.Vector3(.13,.38,1).normalize();
      const right=new T.Vector3().crossVectors(camera.up,direction).normalize();
      const up=new T.Vector3().crossVectors(direction,right);
      const tanY=Math.tan(camera.fov*Math.PI/360),tanX=tanY*camera.aspect;
      let distance=0;
      for(const corner of current.framePoints) {
        const offset=corner.clone().sub(controls.target);
        distance=Math.max(distance,offset.dot(direction)+
          Math.max(Math.abs(offset.dot(right))/tanX,Math.abs(offset.dot(up))/tanY));
      }
      camera.position.copy(controls.target).addScaledVector(direction,distance*1.025);
      controls.update();
      request();
      return;
    }
    const aspect=Math.max(.38,Math.min(camera.aspect,1));
    const factor=1/aspect;
    const axis=current?.bridgeAxis;
    const side=axis ? [-axis[1]*1.25+axis[0]*.44,-axis[0]*1.25-axis[1]*.44] : [.77,1.13];
    camera.position.set(top ? 0 : size*side[0]*factor,targetHeight+size*(top ? 1.68 : axis ? .86 : 1.16)*factor,
      top ? .01 : size*side[1]*factor);
    controls.update();
    request();
  }
  function clear() {
    if (!current) return;
    scene.remove(current.model);
    current.model.traverse(obj=>{ if (obj.isMesh) { obj.geometry.dispose(); obj.material.map?.dispose(); obj.material.dispose(); } });
    current=undefined;
  }
  function load(data,level='high',settings={}) {
    const quality=QUALITY[level];
    const model=makeModel(data,level,settings);
    clear();
    current=model;
    scene.add(current.model);
    size=Math.max(data.width,data.depth);
    targetHeight=current.elevationSpan*.19;
    if(data.generatedMap?.layout==='harbor') {
      targetHeight=data.depth*.032;
      current.framePoints=[];
      for(const x of [-data.width/2,data.width/2]) current.framePoints.push(new T.Vector3(x,0,-data.depth/2));
      // Frame the inhabited shoreline; the open water in front continues below the view.
      for(const water of data.features.water) for(const [x,n] of water.rings[0]) {
        if(n>-data.depth/2+.01) current.framePoints.push(new T.Vector3(x,0,-n));
      }
      for(const b of data.features.buildings) if(b.towerSetbacks) {
        for(const [x,n] of b.rings[0]) current.framePoints.push(new T.Vector3(x,b.height+current.elevationSpan,-n));
      }
    }
    controls.minDistance=Math.max(size*.015,4);
    controls.maxDistance=size*6;
    camera.near=Math.max(1,size*.0005);
    camera.far=size*12;
    renderer.setPixelRatio(Math.min(devicePixelRatio,quality.pixels));
    renderer.shadowMap.enabled=sun.castShadow=Boolean(quality.shadows);
    renderer.shadowMap.needsUpdate=Boolean(quality.shadows);
    sun.position.set(-.72,1.15,.82).multiplyScalar(size);
    sky.intensity=quality.shadows?1.4:1.9;
    if (quality.shadows) {
      const mapSize=Math.min(quality.shadows,renderer.capabilities.maxTextureSize);
      if(sun.shadow.map && sun.shadow.map.width!==mapSize) {sun.shadow.map.dispose();sun.shadow.map=null;}
      sun.shadow.mapSize.set(mapSize,mapSize);
      const bounds=size*.8;
      Object.assign(sun.shadow.camera,{left:-bounds,right:bounds,top:bounds,bottom:-bounds,near:1,far:size*3.2});
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.bias=-.00020;
      sun.shadow.normalBias=Math.max(.10,size*.00022);
      for(const group of [current.layers.buildings,current.layers.bridges]) group.traverse(o=>{
        if(o.isMesh) o.castShadow=true;
      });
      const trees=current.layers.green.getObjectByName('Procedural woodland trees');
      if(trees) trees.castShadow=true;
      for (const group of [current.layers.buildings,current.layers.terrain,current.layers.roads,current.layers.bridges,current.layers.green]) group.traverse(o=>{
        if(o.isMesh) o.receiveShadow=true;
      });
    }
    resize();
    focus();
  }
  function save(blob, model, extension) {
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const {generatedMap,origin}=model.userData;
    const location=generatedMap?`${generatedMap.kind}-${generatedMap.seed}`:`${origin[1].toFixed(4)}-${origin[0].toFixed(4)}`;
    link.href=url;
    link.download=`kent-atlasi-${model.userData.release}-${model.userData.quality}-${location}.${extension}`;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),20000);
  }
  async function download() {
    if (!current) return;
    const model=current.model;
    if(model.userData.infrastructure.status==='failed') throw new Error('Geometri denetiminde geçersiz yüzey bulundu.');
    const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js');
    const buffer=await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true,maxTextureSize:2048});
    save(new Blob([buffer],{type:'model/gltf-binary'}),model,'glb');
  }

  async function renderImage() {
    if(!current) throw new Error('Önce bir 3B sahne oluştur.');
    const model=current.model,quality=QUALITY[model.userData.quality];
    const output=document.createElement('canvas');
    const edge=Math.min(quality.render,renderer.capabilities.maxTextureSize);
    const ratio=camera.aspect;
    output.width=Math.round(ratio>=1?edge:edge*ratio);
    output.height=Math.round(ratio>=1?edge/ratio:edge);
    const originalSize=renderer.getSize(new T.Vector2()), pixelRatio=renderer.getPixelRatio();
    const originalBackground=scene.background;
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(output.width,output.height,false);
      scene.background=new T.Color('#e7ede8');
      renderer.render(scene,camera);
      output.getContext('2d',{alpha:false}).drawImage(renderer.domElement,0,0);
    } finally {
      scene.background=originalBackground;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(originalSize.x,originalSize.y,false);
      request();
    }
    const image=await new Promise(resolve=>output.toBlob(resolve,'image/png'));
    if(!image) throw new Error('PNG dosyası oluşturulamadı.');
    save(image,model,'png');
    return {width:output.width,height:output.height};
  }
  return {
    load, clear, focus, download, renderImage,
    visible(value) { active=value; if (value) {resize();request();} },
    layer(key,value) {
      if(current) current.layers[key].visible=value;
      if(renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate=true;
      request();
    },
  };
}
