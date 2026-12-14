import {createHmac,scrypt,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {promisify} from 'node:util';
import {OWNER_MESSAGE} from '../src/plans.js';

const derive=promisify(scrypt), lifetime=24*60*60*1000;

export function configureAccess(app,path) {
  let settings;
  try {settings=JSON.parse(readFileSync(path,'utf8'));}
  catch(error) { if(error.code!=='ENOENT') throw error; }
  const sign=expires=>createHmac('sha256',settings.signingKey).update(`owner-v3:${expires}`).digest('hex');
  const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
  function hasAccess(req) {
    if(!settings) return false;
    const match=/^Bearer (\d{13})\.([a-f\d]{64})$/.exec(req.get('authorization')??'');
    return Boolean(match && Number(match[1])>Date.now() && equal(Buffer.from(match[2]),Buffer.from(sign(match[1]))));
  }
  const attempts=new Map();
  let checking=0;
  function throttle(req) {
    const now=Date.now();
    const origin=req.get('cf-connecting-ip')||req.ip;
    const entry=attempts.get(origin);
    if(entry&&now<entry.until) return entry;
    if(attempts.size>=256) for(const [ip,value] of attempts) if(now>=value.until) attempts.delete(ip);
    if(attempts.size>=256) return null;
    const next={count:0,until:now+5*60000};
    attempts.set(origin,next);
    return next;
  }
  app.get('/api/access',(req,res)=>res.set('Cache-Control','no-store').json({unlocked:hasAccess(req)}));
  app.post('/api/access',async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!settings) return res.status(503).json({error:OWNER_MESSAGE});
    const code=typeof req.body?.code==='string'?req.body.code.trim().normalize('NFC'):'';
    if(!code||code.length>96) return res.status(400).json({error:'Geçerli bir erişim kodu gir.'});
    const entry=throttle(req);
    if(!entry||entry.count>=6||checking>=4) return res.status(429).json({error:'Biraz bekleyip tekrar dene.'});
    entry.count++;
    checking++;
    try {
      const hash=await derive(code,settings.salt,32);
      if(!equal(hash,Buffer.from(settings.hash,'hex'))) return res.status(403).json({error:'Erişim kodu geçersiz.'});
      const expiresAt=Date.now()+lifetime;
      entry.count=0;
      return res.json({unlocked:true,token:`${expiresAt}.${sign(expiresAt)}`,expiresAt});
    } finally {checking--;}
  });
  return hasAccess;
}
