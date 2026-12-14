import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {PNG} from 'pngjs';
import {BRIDGE_SAMPLE} from '../src/geo.js';

const root = fileURLToPath(new URL('../artifacts/',import.meta.url));
const url = process.env.ATLAS_URL || 'http://127.0.0.1:4173';
const executablePath=process.env.ATLAS_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
import {VERSION as release} from '../src/version.js';
const ownerCode=process.env.ATLAS_OWNER_CODE;
assert.ok(ownerCode,'Set ATLAS_OWNER_CODE for the authenticated browser test');
await mkdir(root,{recursive:true});
const browser = await chromium.launch({executablePath,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1440,height:930},acceptDownloads:true});
  await page.addInitScript(()=>localStorage.setItem('kent-atlasi-preferences-v1',JSON.stringify({language:'tr'})));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>{
    if (request.failure()?.errorText!=='net::ERR_ABORTED') console.log('Failed request',request.url(),request.failure()?.errorText);
  });
  await page.goto(url);
  assert.ok(await page.locator('#launcher').isVisible());
  let resumeWorkspace;
  const heldWorkspace=new Promise(resolve=>{resumeWorkspace=resolve;});
  const workspaceModule=/\/(?:assets\/main-[^/]+|src\/main)\.js(?:\?.*)?$/;
  await page.route(workspaceModule,async route=>{
    await heldWorkspace;
    await route.continue();
  },{times:1});
  try {
    await Promise.all([page.waitForRequest(workspaceModule),page.click('#start')]);
    assert.equal(await page.locator('#random-map').isVisible(),false);
  }
  finally {resumeWorkspace();}
  await page.click('#random-map');
  await page.locator('#random-dialog[open]').waitFor();
  await page.locator('#random-dialog form[method=dialog] button').click();
  await page.locator('#map[data-ready=true]').waitFor({timeout:45000});
  const quality=page.locator('#quality-range'), resolution=page.locator('#resolution-range');
  const detail=page.locator('#map-detail-range');
  const superDrawing=page.locator('#super-drawing'), proQuality=page.locator('#pro-quality');
  const plans=page.locator('#plans-dialog'), ownerForm=page.locator('#owner-form');
  const choices=slider=>page.locator(`[data-detail-choice][data-detail-slider="${slider}"]`);
  const closePlans=()=>page.getByRole('button',{name:'Kapat',exact:true}).click();
  let ownerHeaders;
  const sample=(query)=>page.request.get(url+'/api/sample',{params:query,headers:ownerHeaders,timeout:90000});
  const waitScene=(predicate)=>page.waitForFunction(predicate,undefined,{timeout:90000});
  assert.equal(await quality.count(),1,'A native scene quality slider is present');
  assert.equal(await resolution.count(),1,'A native map resolution slider is present');
  assert.equal(await quality.getAttribute('type'),'range');
  assert.equal(await resolution.getAttribute('type'),'range');
  assert.equal(await quality.inputValue(),'2');
  assert.equal(await resolution.inputValue(),'1');
  assert.equal(await choices('quality').count(),5);
  assert.equal(await choices('resolution').count(),6);
  assert.equal(await detail.inputValue(),'2');
  assert.equal(await page.locator('#map-detail-choices .locked').count(),3);
  for (const [index,label] of ['SD','HD','FHD','QHD','UHD','FUHD'].entries()) {
    assert.equal((await choices('resolution').nth(index).textContent()).trim(),label);
  }
  assert.equal(await superDrawing.getAttribute('aria-pressed'),'false');
  assert.equal(await proQuality.getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('meta[name="application-version"]').getAttribute('content'),release);
  assert.equal(await page.locator('#app-version').textContent(),release);
  assert.equal(await page.locator('#search-form, #layer-panel, #scene-title, #scene-size, #quality-info, #resolution-info, #super-description, #pro-description').count(),0);
  assert.equal(await page.getByText('Dünya görünümü',{exact:true}).count(),0);
  await page.screenshot({path:root+'/world.png'});
  assert.equal(await page.locator('#generate').isDisabled(),true);

  let releaseRequest;
  const heldRequest=new Promise(resolve=>{releaseRequest=resolve;});
  await page.route('**/api/scene?bounds=*',async route=>{
    await heldRequest;
    await route.abort('aborted').catch(()=>{});
  },{times:1});
  await page.click('#example');
  await page.locator('#loading').waitFor();
  await page.screenshot({path:root+'/loading.png'});
  await page.click('#cancel-load');
  releaseRequest();
  await page.locator('#loading').waitFor({state:'hidden'});
  assert.equal(await page.locator('#generate').isEnabled(),true);
  await page.waitForTimeout(900);
  await page.click('#clear');
  await page.click('#draw');
  const map=await page.locator('#map').boundingBox();
  await page.mouse.move(map.x+map.width*.31,map.y+map.height*.63);
  await page.mouse.down();
  await page.mouse.move(map.x+map.width*.46,map.y+map.height*.78,{steps:10});
  assert.notEqual(await page.locator('#area').textContent(),'—');
  await page.mouse.up();
  assert.equal(await page.locator('#generate').isEnabled(),true);
  await page.screenshot({path:root+'/selection.png'});
  const [drawResponse]=await Promise.all([
    page.waitForResponse(response=>new URL(response.url()).pathname==='/api/scene',{timeout:90000}),
    page.click('#generate'),
  ]);
  assert.equal(drawResponse.status(),200,(await drawResponse.text()).slice(0,400));
  await page.locator('#loading').waitFor({state:'hidden',timeout:90000});
  assert.equal(await page.locator('#scene-panel').isVisible(),true,await page.locator('#preview-status').textContent());
  await page.click('#tab-map');
  await page.click('#clear');
  assert.equal(await page.locator('#area').textContent(),'—');

  await page.click('#example');
  await page.locator('#scene-panel canvas').waitFor({timeout:90000});
  assert.equal(await page.locator('#area').textContent(),'6,58');
  assert.equal(await page.locator('#layers input').count(),6);
  await page.locator('#loading').waitFor({state:'hidden'});
  await quality.focus();
  await quality.press('ArrowLeft');
  assert.equal(await quality.inputValue(),'1');
  await page.locator('#loading').waitFor({state:'hidden'});
  await choices('quality').nth(0).click();
  assert.equal(await quality.inputValue(),'0');
  await page.locator('#loading').waitFor({state:'hidden'});
  await choices('quality').nth(4).click();
  await plans.waitFor();
  assert.equal(await quality.inputValue(),'0');
  assert.equal(await page.locator('#plan-options .locked').count(),5);
  assert.equal(await ownerForm.isVisible(),false);
  assert.equal(await page.locator('#plan-options .locked svg').count(),5);
  await page.getByRole('button',{name:/Premium 35 km²/}).click();
  assert.match(await page.locator('#plan-status').textContent(),/sahibinin vermesi/);
  await page.screenshot({path:root+'/plans.png'});
  await page.setViewportSize({width:390,height:844});
  assert.ok((await plans.boundingBox()).width<390);
  await page.setViewportSize({width:1440,height:930});
  assert.equal((await sample({quality:'xmax'})).status(),403);
  assert.equal((await sample({plan:'premium',resolution:'fhd'})).status(),403);
  assert.equal((await sample({superDrawing:'1'})).status(),403);
  await closePlans();
  await choices('resolution').nth(2).click();
  await plans.waitFor();
  assert.equal(await resolution.inputValue(),'1');
  async function signIn() {
    await page.click('#owner-entry');
    await ownerForm.waitFor();
    const ownerCodeField=page.locator('#owner-code');
    await ownerCodeField.fill(ownerCode);
    const [accessResponse]=await Promise.all([
      page.waitForResponse(response=>new URL(response.url()).pathname==='/api/access'&&response.request().method()==='POST'),
      ownerCodeField.press('Enter'),
    ]);
    assert.equal(accessResponse.status(),200);
    const access=await accessResponse.json();
    assert.equal(access.unlocked,true);
    ownerHeaders={Authorization:`Bearer ${access.token}`};
    await page.locator('#owner-entry').waitFor({state:'hidden'});
  }
  await signIn();
  assert.equal(await plans.locator('.plan-item.locked').count(),0);
  await page.reload();
  ownerHeaders=undefined;
  await page.click('#start');
  await page.locator('#map[data-ready=true]').waitFor({timeout:45000});
  assert.equal((await (await page.request.get(url+'/api/access')).json()).unlocked,false);
  await page.click('#plans');
  await plans.waitFor();
  assert.equal(await plans.locator('.plan-item.locked').count(),5);
  assert.ok(await choices('quality').nth(3).evaluate(element=>element.classList.contains('locked')));
  assert.ok(await choices('quality').nth(4).evaluate(element=>element.classList.contains('locked')));
  await signIn();
  assert.equal(await page.locator('#plan-options .locked').count(),0);
  await closePlans();
  const selectPlan=async(name)=>{
    if (!await plans.isVisible()) await page.click('#plans');
    await plans.getByRole('button',{name}).click();
    await plans.waitFor({state:'hidden'});
  };
  await choices('resolution').nth(2).click();
  await plans.waitFor();
  assert.equal(await resolution.inputValue(),'1');
  assert.equal((await sample({resolution:'fhd'})).status(),403);
  const sdResponse=await sample({resolution:'sd'});
  assert.equal(sdResponse.status(),200);
  const sd=await sdResponse.json();
  assert.equal(sd.resolution.preset,'sd');

  await selectPlan(/^Premium 35 km²/);
  assert.equal(await page.locator('#map-detail-choices .locked').count(),3);
  assert.equal((await sample({plan:'premium',mapDetail:'high'})).status(),403);
  assert.ok(await choices('quality').nth(3).evaluate(element=>element.classList.contains('locked')));
  assert.equal((await sample({plan:'premium',quality:'max'})).status(),403);
  await choices('resolution').nth(2).click();
  assert.equal(await resolution.inputValue(),'2');
  await choices('resolution').nth(3).click();
  await plans.waitFor();
  assert.equal(await resolution.inputValue(),'2');
  assert.equal((await sample({plan:'premium',resolution:'qhd'})).status(),403);
  await selectPlan(/^Pro 45 km²/);
  assert.equal(await page.locator('#map-detail-choices .locked').count(),2);
  await choices('map-detail').nth(3).click();
  assert.equal(await detail.inputValue(),'3');
  assert.equal((await sample({plan:'pro',mapDetail:'ultra'})).status(),403);
  await choices('quality').nth(3).click();
  assert.equal(await quality.inputValue(),'3');
  assert.ok(await choices('quality').nth(4).evaluate(element=>element.classList.contains('locked')));
  assert.equal((await sample({plan:'pro',quality:'xmax'})).status(),403);
  await choices('resolution').nth(3).click();
  assert.equal(await resolution.inputValue(),'3');
  await choices('resolution').nth(4).click();
  await plans.waitFor();
  assert.equal(await resolution.inputValue(),'3');
  assert.equal((await sample({plan:'pro',resolution:'uhd'})).status(),403);
  await closePlans();
  await superDrawing.click();
  await plans.waitFor();
  assert.equal(await superDrawing.getAttribute('aria-pressed'),'false');
  await closePlans();
  await proQuality.click();
  await plans.waitFor();
  assert.equal(await proQuality.getAttribute('aria-pressed'),'false');
  assert.equal((await sample({plan:'pro',proQuality:'1'})).status(),403);
  await selectPlan(/^Ultra 100 km²/);
  assert.equal(await page.locator('#map-detail-choices .locked').count(),1);
  assert.equal((await sample({plan:'ultra',mapDetail:'max'})).status(),403);
  await choices('resolution').nth(4).click();
  assert.equal(await resolution.inputValue(),'4');
  await choices('resolution').nth(5).click();
  await plans.waitFor();
  assert.equal(await resolution.inputValue(),'4');
  assert.equal((await sample({plan:'ultra',resolution:'fuhd'})).status(),403);
  assert.equal((await sample({plan:'ultra',quality:'xmax'})).status(),403);
  await selectPlan(/^Max 255 km²/);
  await choices('map-detail').nth(5).click();
  assert.equal(await detail.inputValue(),'5');
  await choices('resolution').nth(5).click();
  assert.equal(await resolution.inputValue(),'5');
  await choices('quality').nth(4).click();
  await selectPlan(/^Ultra 100 km²/);
  assert.equal(await detail.inputValue(),'4');
  assert.equal(await resolution.inputValue(),'4');
  assert.equal(await quality.inputValue(),'3');
  await selectPlan(/^Max 255 km²/);
  await choices('map-detail').nth(5).click();
  await choices('resolution').nth(4).click();
  await superDrawing.click();
  await proQuality.click();
  assert.equal(await superDrawing.getAttribute('aria-pressed'),'true');
  assert.equal(await proQuality.getAttribute('aria-pressed'),'true');
  await choices('quality').nth(4).click();
  assert.equal(await quality.inputValue(),'4');
  await page.screenshot({path:root+'/enhanced-controls.png'});
  const [upgradeResponse]=await Promise.all([
    page.waitForResponse(response=>{
      const requestUrl=new URL(response.url());
      if (!['/api/scene','/api/sample'].includes(requestUrl.pathname)) return false;
      const query=requestUrl.searchParams;
      return query.get('plan')==='max'&&query.get('quality')==='xmax'&&query.get('resolution')==='uhd'&&query.get('mapDetail')==='max'
        &&query.get('superDrawing')==='1'&&query.get('proQuality')==='1';
    },{timeout:90000}),
    page.click('#example'),
  ]);
  assert.equal(upgradeResponse.status(),200);
  const upgrade=await upgradeResponse.json();
  assert.equal(upgrade.resolution.preset,'uhd');
  assert.equal(upgrade.mapDetail,'max');
  assert.ok(upgrade.resolution.columns>sd.resolution.columns);
  assert.ok(upgrade.resolution.rows>sd.resolution.rows);
  assert.ok(Array.isArray(upgrade.features.detailPoints));
  await waitScene(()=>!document.getElementById('scene-panel').hidden);
  await page.locator('#loading').waitFor({state:'hidden'});
  await page.waitForTimeout(700);
  await page.screenshot({path:root+'/scene.png'});
  assert.equal(await page.locator('#layers').isVisible(),false);
  await page.locator('#layer-menu summary').click();
  await page.getByRole('checkbox',{name:'Binalar'}).uncheck();
  assert.equal(await page.getByRole('checkbox',{name:'Binalar'}).isChecked(),false);
  await page.getByRole('checkbox',{name:'Binalar'}).check();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#layers').isVisible(),false);

  const [download] = await Promise.all([page.waitForEvent('download',{timeout:90000}),page.click('#export')]);
  await download.saveAs(root+'/istanbul.glb');
  const glb=await readFile(root+'/istanbul.glb');
  assert.equal(glb.toString('ascii',0,4),'glTF');
  assert.equal(glb.length,glb.readUInt32LE(8));
  const sceneDoc = JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  assert.ok(sceneDoc.meshes.length>=7);
  assert.ok(sceneDoc.nodes.some(node=>node.name==='Building footprints'&&Number.isInteger(node.mesh)));
  assert.ok(sceneDoc.nodes.some(node=>node.name==='Building facade and roof detail'));
  assert.ok(sceneDoc.nodes.some(node=>node.name==='Road markings and curbs'));
  const metadata=sceneDoc.nodes.find(node=>node.extras?.release===release)?.extras;
  assert.equal(metadata?.quality,'xmax');
  assert.equal(metadata.resolution,'uhd');
  assert.equal(metadata.mapDetailLevel,'max');
  assert.equal(metadata.superDrawing,true);
  assert.equal(metadata.proQuality,true);
  assert.ok(metadata.mapDetail.points+metadata.mapDetail.lines+metadata.mapDetail.pathEdges>0);
  assert.ok(metadata.coordinateSystem.includes('metre'));
  assert.notEqual(metadata.infrastructure.status,'failed');
  assert.ok(metadata.infrastructure.nodes.find(node=>node.id==='geometry').metrics.vertices>0);
  assert.ok(sceneDoc.nodes.some(node=>node.name==='Procedural park shrubs and grasses'));
  assert.deepEqual(errors,[]);
  const [render]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.click('#render')]);
  await render.saveAs(root+'/xmax-render.png');
  const png=PNG.sync.read(await readFile(root+'/xmax-render.png'));
  assert.equal(Math.max(png.width,png.height),3840);
  const colors = new Set();
  for (let i=0;i<png.data.length;i+=4*1009) colors.add(png.data[i]+':'+png.data[i+1]+':'+png.data[i+2]);
  assert.ok(colors.size>100,'render consists of the model and background');

  await page.setViewportSize({width:390,height:844});
  await page.click('#tab-map');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  await page.screenshot({path:root+'/mobile.png',fullPage:true});
  await page.setViewportSize({width:1440,height:930});
  await Promise.all([
    page.waitForResponse(response=>new URL(response.url()).searchParams.get('bounds')===BRIDGE_SAMPLE.join(','),{timeout:90000}),
    page.goto(url+'/?ornek=bogaz'),
  ]);
  await waitScene(()=>!document.getElementById('scene-panel').hidden);
  await page.locator('#loading').waitFor({state:'hidden'});
  await page.screenshot({path:root+'/bogaz.png'});
  assert.deepEqual(errors,[]);
  console.log('Browser verified owner entry, plan gates, map sampling, bridge preview, XMax GLB and PNG',glb.length,png.width,png.height);
} finally { await browser.close(); }
