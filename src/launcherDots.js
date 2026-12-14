import {onPreferencesChanged,preferences} from './preferences.js';

const radius=105;
const maxShift=26;

export function mountLauncherDots(launcher,canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx) return;

  const motion=matchMedia('(prefers-reduced-motion: no-preference) and (any-hover: hover) and (any-pointer: fine)');
  let width=0,height=0,step=18,edge=0,dotRadius,columns=[];
  let pointer,amount=0,frame=0,lastFrame=0;

  function paint() {
    ctx.clearRect(0,0,width,height);
    const firstY=(height%step)/2;
    for(const {x,opacity} of columns) {
      ctx.beginPath();
      const dx=pointer?x-pointer.x:Infinity;
      for(let y=firstY;y<height;y+=step) {
        let px=x,py=y;
        if(Math.abs(dx)<radius&&amount>0) {
          const dy=y-pointer.y,distance=Math.hypot(dx,dy);
          if(distance<radius) {
            const displacement=maxShift*(1-distance/radius)**2*amount;
            px+=distance?dx/distance*displacement:displacement;
            py+=distance?dy/distance*displacement:0;
          }
        }
        ctx.moveTo(px+dotRadius,py);
        ctx.arc(px,py,dotRadius,0,Math.PI*2);
      }
      ctx.globalAlpha=opacity;
      ctx.fill();
    }
  }

  function tick(time) {
    frame=0;
    const elapsed=lastFrame?Math.min(32,time-lastFrame):16;
    const target=pointer?.inside?1:0;
    amount+=(target-amount)*Math.min(1,elapsed/85);
    if(Math.abs(amount-target)<.01) amount=target;
    paint();
    if(amount!==target) {
      lastFrame=time;
      frame=requestAnimationFrame(tick);
    } else lastFrame=0;
  }

  function schedule() {
    if(!frame&&width&&height&&!canvas.hidden) frame=requestAnimationFrame(tick);
  }

  function resize() {
    cancelAnimationFrame(frame);
    frame=lastFrame=0;
    pointer=undefined;
    amount=0;
    width=launcher.clientWidth;
    height=launcher.clientHeight;
    const interactive=preferences.motion&&motion.matches&&width>0&&height>0;
    canvas.hidden=!interactive;
    launcher.classList.toggle('has-pointer-dots',interactive);
    if(!interactive) return;

    const ratio=Math.min(devicePixelRatio,1.5);
    canvas.width=Math.round(width*ratio);
    canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const style=getComputedStyle(launcher);
    ctx.fillStyle=style.getPropertyValue('--launcher-dot-color').trim();
    dotRadius=parseFloat(style.getPropertyValue('--launcher-dot-radius'));
    const compact=matchMedia('(max-width:600px)').matches;
    step=compact?13:18;
    edge=compact?34:Math.max(20,(width-660)/2);
    columns=[];
    for(let x=step/2;x<edge;x+=step) {
      const fraction=x/edge;
      const fade=fraction<.12?1:fraction<.68?1-(fraction-.12)*.71:(1-fraction)*1.875;
      columns.push({x,opacity:fade},{x:width-x,opacity:fade});
    }
    paint();
  }

  function release() {
    if(pointer?.inside) {
      pointer.inside=false;
      schedule();
    }
  }

  launcher.addEventListener('pointermove',event=>{
    if(canvas.hidden||event.pointerType==='touch') return;
    const bounds=launcher.getBoundingClientRect();
    const x=event.clientX-bounds.left,y=event.clientY-bounds.top;
    if(x>edge+radius&&x<width-edge-radius) {release();return;}
    pointer={x,y,inside:true};
    schedule();
  },{passive:true});
  launcher.addEventListener('pointerleave',release);
  launcher.addEventListener('pointercancel',release);
  window.addEventListener('blur',release);
  motion.addEventListener('change',resize);
  onPreferencesChanged((next,previous)=>{if(next.motion!==previous.motion||next.theme!==previous.theme) resize();});
  new ResizeObserver(resize).observe(launcher);
}
