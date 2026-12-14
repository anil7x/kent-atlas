const width=14, depth=11;
const river=y=>7+.85*Math.sin(y*.48)-.045*y;
const edge=(y,side)=>river(y)+side*(1.18+.16*Math.cos(y*.56));
const levels=Array.from({length:23},(_,i)=>i*depth/22);
const palettes=[
  ['#faf5e8','#ded8cb','#bdbfb0','#b6bdb0'],
  ['#f7e4d2','#dfc2ac','#bf9e8b','#af8774'],
  ['#eef3e9','#b9cfc5','#91aaa3','#7e9c95'],
  ['#e3eeea','#9ebeb9','#789d9a','#6b9a98'],
];

export function mountAtlasIllustration(canvas) {
  const ctx=canvas.getContext('2d');
  if(!ctx) return;

  const render=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    const ratio=Math.min(devicePixelRatio,2), unit=Math.min(w/27,h/15);
    canvas.width=Math.round(w*ratio);
    canvas.height=Math.round(h*ratio);
    ctx.scale(ratio,ratio);
    const project=([x,y,z=0])=>[w*.5+(x-y-(width-depth)/2)*unit,h*.54+((x+y-(width+depth)/2)*.44-z)*unit];

    function trace(points) {
      ctx.beginPath();
      for(const [i,point] of points.entries()) {
        const [x,y]=project(point);
        if(i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
      }
    }
    function face(points,fill) {
      trace(points);
      ctx.closePath();
      ctx.fillStyle=fill;
      ctx.fill();
    }
    function line(points,color,size,dash=[]) {
      trace(points);
      ctx.strokeStyle=color;
      ctx.lineWidth=size*unit;
      ctx.setLineDash(dash.map(length=>length*unit));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const flat=(x,y,a,b,z=0)=>[[x,y,z],[x+a,y,z],[x+a,y+b,z],[x,y+b,z]];

    function block(x,y,a,b,base,height,colors) {
      const [,left,front,right]=flat(x,y,a,b,base);
      const [tBack,tLeft,tFront,tRight]=flat(x,y,a,b,base+height);
      face([left,front,tFront,tLeft],colors[2]);
      face([front,right,tRight,tFront],colors[1]);
      face([tBack,tLeft,tFront,tRight],colors[0]);
    }

    function building(x,y,a,b,height,theme,roof) {
      const colors=palettes[theme];
      block(x,y,a,b,0,height,colors);
      const floor=Math.max(1,Math.floor(height/.46));
      for(let f=0;f<floor;f++) {
        const z=(f+.4)*height/floor;
        const lift=Math.min(.16,height/floor*.42);
        line([[x+a*.15,y+b,z],[x+a*.85,y+b,z]],colors[3],lift,[a*.105,a*.077]);
        line([[x+a,y+b*.16,z],[x+a,y+b*.85,z]],colors[3],lift,[b*.13,b*.085]);
      }
      if(roof) block(x+a*.28,y+b*.27,a*.45,b*.45,height,.12,['#eaf0e7','#b8c2ba','#99afa4']);
    }

    ctx.shadowOffsetY=unit*.9;
    ctx.shadowBlur=unit*1.8;
    ctx.shadowColor='#294f4733';
    face(flat(0,0,width,depth,-.52),'#afc6b5');
    ctx.shadowBlur=ctx.shadowOffsetY=0;
    block(0,0,width,depth,-.51,.51,['#89bec0','#b1c8b4','#87a99e']);
    for(const side of [-1,1]) {
      const x=side<0?0:width;
      face([[x,0],...levels.map(y=>[edge(y,side),y]),[x,depth]],'#d7e4c9');
      line(levels.map(y=>[edge(y,side),y]),'#ebead4',.13);
    }
    for(let i=1;i<24;i++) {
      const y=i*.43;
      const x=river(y)+Math.sin(i*3)*.6;
      line([[x-.27,y],[x+.28,y]],i%3?'#abd2d0':'#c2ded9',.023);
    }

    const streets=[
      [[.45,2.7],[4.9,2.7]],[[.45,5.8],[5.57,5.8]],[[.45,8.43],[5.0,8.43]],
      [[1.22,.38],[1.22,10.54]],[[3.68,.38],[3.68,10.54]],
      [[9.12,2.7],[13.58,2.7]],[[9.08,5.8],[13.58,5.8]],[[8.75,8.43],[13.58,8.43]],
      [[9.65,.38],[9.65,10.54]],[[11.76,.38],[11.76,10.54]],
    ];
    for(const path of streets) {
      line(path,'#eef1df',.38);
      line(path,'#a7b5a4',.23);
      line(path,'#ebefda',.023,[.16,.13]);
    }
    const bridgeY=5.8, start=edge(bridgeY,-1)-.1, end=edge(bridgeY,1)+.3;
    const bridgeWidth=end-start;
    block(start,bridgeY-.39,bridgeWidth,.78,-.18,.20,['#a2b4a8','#b2c0ad','#8ca59a']);
    line([[start,bridgeY,.023],[end,bridgeY,.023]],'#f4f2df',.035,[.29,.18]);
    for(const y of [bridgeY-.39,bridgeY+.39]) line([[start,y,.065],[end,y,.065]],'#e9e9d3',.045);

    const objects=[];
    const city=[
      [1.59,.51,1.44,1.72,.59,0],[4.03,.72,.98,1.58,.44,1],
      [10.04,.72,1.27,1.57,1.66,2],[12.1,.80,1.22,1.4,.70,0],
      [1.53,3.08,.83,1.10,.66,1],[2.50,3.09,.80,1.10,.72,0],[1.57,4.37,1.62,.96,1.15,2],
      [4.00,3.22,1.29,1.89,1.40,2],[10.01,3.10,1.32,1.91,2.73,3],[12.13,3.31,1.19,1.64,3.78,3],
      [1.65,6.13,1.63,1.91,1.07,0],[4.04,6.21,.77,.93,.52,1],
      [10.03,6.2,1.34,1.71,1.95,0],[12.08,6.30,1.32,1.72,2.55,2],
      [1.61,8.79,1.57,1.39,.78,0],[4.03,9.02,.91,1.16,.7,1],
      [10.02,8.98,1.36,1.22,.77,1],[12.15,8.94,1.25,1.30,1.29,0],
    ];
    for(const [x,y,a,b,height,theme] of city) objects.push({order:x+y+(a+b)/2,draw:()=>building(x,y,a,b,height,theme,height>1)});

    const green=[[.58,1.68],[.82,4.81],[.63,7.13],[.83,9.87],[4.29,7.64],[5.08,7.18],[4.64,7.28],[5.14,7.85],
      [5.38,3.35],[5.24,4.12],[9.1,4.2],[9.05,4.78],[8.83,7.32],[8.82,7.81],[9.12,7.51],[9.2,9.8],[13.55,9.70]];
    for(const [x,y] of green) objects.push({order:x+y,draw:()=>{
      const [sx,sy]=project([x,y,.32]);
      line([[x,y,0],[x,y,.31]],'#819975',.042);
      ctx.beginPath();
      ctx.ellipse(sx,sy,.17*unit,.235*unit,0,0,Math.PI*2);
      ctx.fillStyle=y%1>.5?'#82ad80':'#a7c395';
      ctx.fill();
    }});
    objects.sort((a,b)=>a.order-b.order);
    for(const object of objects) object.draw();
  };

  new ResizeObserver(render).observe(canvas);
}
