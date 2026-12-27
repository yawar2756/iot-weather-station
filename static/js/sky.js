// The active reading drives the scene. Forecast days never change current conditions.
const updateWeatherSky = (() => {
  const scene = document.querySelector('.scene');
  const layer = document.createElement('div');
  layer.className = 'atmosphere';
  layer.setAttribute('aria-hidden','true');
  layer.innerHTML = '<i></i><i></i><canvas></canvas>';
  scene.append(layer);
  const canvas = layer.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width, height, frame, last, particles=[], visible=true, kind='', wind=0;

  function resize(){
    width=scene.clientWidth;
    height=scene.clientHeight;
    if(!width || !height || !ctx)return;
    const ratio=Math.min(devicePixelRatio,1.5);
    canvas.width=Math.round(width*ratio);
    canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const count=Math.min(190,Math.ceil(width*height/(kind==='drizzle'?4500:2000)));
    particles=Array.from({length:count},()=>({
      x:Math.random()*width,y:Math.random()*height,
      z:.3+Math.random()*.7,phase:Math.random()*Math.PI*2
    }));
    sync();
  }
  function draw(now){
    const dt=last?Math.min((now-last)/1000,.08):0;
    last=now;
    const snow=kind==='snow',fine=kind==='drizzle';
    ctx.clearRect(0,0,width,height);
    ctx.fillStyle='#effbff';
    ctx.strokeStyle='#bde7ff';
    ctx.lineCap='round';
    for(const p of particles){
      const speed=snow?23+48*p.z:(fine?190:420)*(p.z+.5);
      const drift=snow?wind+Math.sin(now*.0016+p.phase)*17:wind*3+32;
      p.x=(p.x+dt*drift+width)%width;
      p.y+=dt*speed;
      if(p.y>height+15){p.y=-15;p.x=Math.random()*width}
      ctx.globalAlpha=p.z*(snow?.94:.64);
      ctx.beginPath();
      if(snow){
        ctx.arc(p.x,p.y,.5+p.z*1.8,0,Math.PI*2);
        ctx.fill();
      }else{
        ctx.lineWidth=.55+p.z*.7;
        ctx.moveTo(p.x,p.y);
        ctx.lineTo(p.x-drift*.026,p.y-speed*.026);
        ctx.stroke();
      }
    }
  }
  function tick(now){
    if(!last || now-last>=32)draw(now);
    frame=requestAnimationFrame(tick);
  }
  function sync(){
    cancelAnimationFrame(frame);
    last=0;
    const active=visible && !document.hidden;
    scene.classList.toggle('sky-paused',!active);
    if(!ctx || !width)return;
    ctx.clearRect(0,0,width,height);
    if(!active || !['rain','snow','drizzle','storm'].includes(kind))return;
    if(reduced.matches)draw(performance.now());
    else frame=requestAnimationFrame(tick);
  }
  if(window.ResizeObserver)new ResizeObserver(resize).observe(scene);
  else window.addEventListener('resize',resize);
  if(window.IntersectionObserver)new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;sync();
  }).observe(scene);
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  return function({code,rain='',speed,day,time}={}){
    const hour=time?Number(time.slice(11,13)):Number(new Intl.DateTimeFormat('en-GB',{hour:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date()));
    scene.classList.toggle('night',day===0 || (day!==1 && (hour<6 || hour>=18)));
    wind=Math.min(60,Math.max(0,Number(speed)||0))*1.5;
    let next='clear';
    if(Number.isFinite(code)){
      if(code>=95)next='storm';
      else if((code>=71&&code<=77)||code===85||code===86)next='snow';
      else if(code>=61)next='rain';
      else if(code>=51)next='drizzle';
      else if(code>=45)next='fog';
      else if(code===3)next='overcast';
      else if(code>0)next='clouds';
    }else if(/storm/i.test(rain))next='storm';
    else if(/drizzle/i.test(rain))next='drizzle';
    else if(/rain/i.test(rain)&&!/^no rain/i.test(rain))next='rain';
    if(next===kind)return;
    kind=next;
    scene.dataset.sky=kind;
    resize();
  };
})();
