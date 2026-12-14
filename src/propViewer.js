import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

export function createPropViewer(container) {
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  container.append(renderer.domElement);
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.01,50);
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.maxPolarAngle=Math.PI*.49;
  controls.addEventListener('change',draw);
  const light=new T.DirectionalLight('#fff3e2',2.7);
  light.castShadow=true;
  light.shadow.mapSize.set(2048,2048);
  light.position.set(3,5,4);
  scene.add(new T.HemisphereLight('#f3fbff','#a9ab9f',2),light);
  let model, grid;
  function draw() {
    if(container.clientWidth&&container.clientHeight) renderer.render(scene,camera);
  }
  function resize() {
    const {clientWidth:w,clientHeight:h}=container;
    if(!w||!h)return;
    renderer.setSize(w,h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(container);
  return {
    show(next) {
      if(model) {
        scene.remove(model,grid);
        grid.geometry.dispose();grid.material.dispose();
        const materials=new Set();
        model.traverse(part=>{if(part.isMesh){part.geometry.dispose();materials.add(part.material);}});
        for(const material of materials) {material.map?.dispose();material.dispose();}
      }
      model=next;
      const size=new T.Box3().setFromObject(model).getSize(new T.Vector3());
      const span=Math.max(size.x,size.y,size.z);
      model.traverse(part=>{if(part.isMesh) part.castShadow=part.receiveShadow=!part.material.transparent;});
      light.target.position.set(0,size.y*.5,0);
      scene.add(light.target);
      light.position.set(span*1.5,span*2.6,span*1.7);
      Object.assign(light.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:span*.05,far:span*6});
      light.shadow.camera.updateProjectionMatrix();
      light.shadow.normalBias=span*.0006;
      grid=new T.GridHelper(span*3,16,'#bacbbd','#d3dfd4');
      grid.position.y=-.003;
      scene.add(model,grid);
      controls.target.set(0,size.y*.48,0);
      const distance=span*Math.max(1,1.2/camera.aspect);
      camera.position.set(distance*1.35,controls.target.y+distance*.9,distance*1.52);
      camera.near=span*.005;
      camera.far=span*20;
      controls.minDistance=span*.55;
      controls.maxDistance=span*7;
      controls.update();resize();
    },
    async download() {
      const selected=model;
      const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js');
      const buffer=await new GLTFExporter().parseAsync(selected,{binary:true});
      const url=URL.createObjectURL(new Blob([buffer],{type:'model/gltf-binary'}));
      const link=document.createElement('a');
      link.href=url;link.download=`kent-atlasi-${selected.userData.kind}.glb`;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),20000);
    },
    capture() {
      return new Promise((resolve,reject)=>{
        const {clientWidth:width,clientHeight:height}=container;
        if(!width||!height) {reject(new Error('Önizleme görünür olmalı.'));return;}
        const factor=1600/Math.max(width,height), pixelRatio=renderer.getPixelRatio();
        grid.visible=false;
        try {
          renderer.setPixelRatio(1);
          renderer.setSize(Math.round(width*factor),Math.round(height*factor),false);
          renderer.render(scene,camera);
          renderer.domElement.toBlob(image=>{
            if(image) resolve(image);
            else reject(new Error('Önizleme görüntüsü alınamadı.'));
          },'image/png');
        } finally {
          grid.visible=true;
          renderer.setPixelRatio(pixelRatio);
          resize();
        }
      });
    },
  };
}
