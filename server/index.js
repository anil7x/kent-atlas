import express from 'express';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {SAMPLE,validateBounds} from '../src/geo.js';
import {scene,search} from './data.js';
import {PLANS,RESOLUTIONS,MAP_DETAILS,DETAIL_PLAN,allowsPlan,qualityPlan,OWNER_MESSAGE} from '../src/plans.js';
import {configureAccess} from './access.js';
import {registerPropGeneration} from './propGeneration.js';

const app = express();
const root = fileURLToPath(new URL('../',import.meta.url));
const port = Number(process.env.PORT || 4173);
app.disable('x-powered-by');
app.use('/api/access',express.json({limit:'1kb'}));
app.use('/api/prop',express.json({limit:'4kb'}));
registerPropGeneration(app,resolve(root,'.local','prop-engine','api-key.txt'));
const hasAccess=configureAccess(app,resolve(root,'.local','owner.json'));

app.get('/api/search', async (req,res) => {
  const input = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (input.length < 2 || input.length > 100) return res.status(400).json({error:'2–100 karakterli bir yer adı gir.'});
  try { res.json(await search(input)); }
  catch (error) {
    console.error('Search:',error.message);
    res.status(503).json({error:'Yer araması şu an kullanılamıyor. Haritada gezinerek alan seçebilirsin.'});
  }
});

async function sendScene(bounds,req,res) {
  const plan=typeof req.query.plan==='string'&&Object.hasOwn(PLANS,req.query.plan)?req.query.plan:'standard';
  const resolution=req.query.resolution??'hd';
  if(typeof resolution!=='string'||!Object.hasOwn(RESOLUTIONS,resolution)) {
    return res.status(400).json({error:'Geçerli bir harita çözünürlüğü seç.'});
  }
  const mapDetail=req.query.mapDetail??'normal';
  if(typeof mapDetail!=='string'||!Object.hasOwn(MAP_DETAILS,mapDetail)) {
    return res.status(400).json({error:'Geçerli bir harita detayı seç.'});
  }
  const superDrawing=req.query.superDrawing==='1',proQuality=req.query.proQuality==='1';
  const requiredQualityPlan=qualityPlan(req.query.quality);
  if((plan!=='standard'||requiredQualityPlan!=='standard')&&!hasAccess(req)) {
    return res.status(403).set('Cache-Control','no-store').json({error:OWNER_MESSAGE});
  }
  if(plan!=='standard'||requiredQualityPlan!=='standard') res.set('Cache-Control','no-store');
  if(!allowsPlan(plan,requiredQualityPlan)) {
    return res.status(403).json({error:`Bu sahne kalitesi için ${PLANS[requiredQualityPlan].name} planı gerekir.`});
  }
  const requiredDetailPlan=MAP_DETAILS[mapDetail].minPlan;
  if(!allowsPlan(plan,requiredDetailPlan)) {
    return res.status(403).json({error:`Bu harita detayı için ${PLANS[requiredDetailPlan].name} planı gerekir.`});
  }
  const required=RESOLUTIONS[resolution].minPlan;
  if(!allowsPlan(plan,required)) return res.status(403).json({error:`${RESOLUTIONS[resolution].label} için ${PLANS[required].name} planı gerekir.`});
  if((superDrawing||proQuality)&&!allowsPlan(plan,DETAIL_PLAN)) return res.status(403).json({error:'Ek sahne detayları için Ultra planı gerekir.'});
  try { validateBounds(bounds,PLANS[plan].area); }
  catch (error) { return res.status(400).json({error:error.message}); }
  try { return res.json(await scene(bounds,{resolution,mapDetail,superDrawing,proQuality})); }
  catch (error) {
    console.error('Scene:',error.message);
    const message = error.message.startsWith('Seçimde') ? error.message
      : 'Harita verisi şu an alınamadı. Biraz sonra yeniden dene.';
    return res.status(503).json({error:message});
  }
}

app.get('/api/scene',(req,res)=> {
  const input = typeof req.query.bounds === 'string' ? req.query.bounds : '';
  const bounds = input.split(',').map(value=>value.trim() ? Number(value) : NaN);
  return sendScene(bounds,req,res);
});
app.get('/api/sample',(req,res)=>sendScene(SAMPLE,req,res));
app.use(express.static(resolve(root,process.env.ATLAS_DIST||'dist')));
app.listen(port,'127.0.0.1',()=>console.log(`Kent Atlası http://127.0.0.1:${port}`));
