import {scene} from '../server/data.js';
import {BRIDGE_SAMPLE,SAMPLE,validateBounds} from '../src/geo.js';
import {makeModel} from '../src/model.js';

const samples={istanbul:SAMPLE,bosphorus:BRIDGE_SAMPLE,seattle:[-122.392,47.572,-122.318,47.618]};
const [selection='istanbul',resolution='uhd',quality='xmax']=process.argv.slice(2);
const bounds=Object.hasOwn(samples,selection)?samples[selection]:selection.split(',').map(Number);
validateBounds(bounds,Infinity);
const source=await scene(bounds,{resolution,superDrawing:true,proQuality:true});
const {model}=makeModel(source,quality,{resolution,superDrawing:true,proQuality:true});
const report=model.userData.infrastructure;
console.log(JSON.stringify({selection,bounds,release:model.userData.release,resolution:source.resolution,quality,warnings:source.warnings,...report},null,2));
if(report.status==='failed') process.exitCode=1;
