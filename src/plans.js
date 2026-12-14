export const PLANS={
  standard:{name:'Standart',area:25},premium:{name:'Premium',area:35},pro:{name:'Pro',area:45},
  ultra:{name:'Ultra',area:100},max:{name:'Max',area:255},unlimited:{name:'Sınırsız',area:Infinity},
};
export const OWNER_MESSAGE='Bu planı uygulama sahibinin vermesi gerekir.';
const qualityPlans={max:'pro',xmax:'max'};
export const qualityPlan=key=>Object.hasOwn(qualityPlans,key)?qualityPlans[key]:'standard';
export const RESOLUTIONS={
  sd:{label:'SD',minPlan:'standard'}, hd:{label:'HD',minPlan:'standard'},
  fhd:{label:'FHD',minPlan:'premium'}, qhd:{label:'QHD',minPlan:'pro'},
  uhd:{label:'UHD',minPlan:'ultra'}, fuhd:{label:'FUHD',minPlan:'max'},
};
export const MAP_DETAILS={
  veryLow:{label:'Çok Düşük',minPlan:'standard',grid:.55,lines:2.4,trees:1.65,treeSides:-2},
  low:{label:'Düşük',minPlan:'standard',grid:.76,lines:1.6,trees:1.27,treeSides:-1},
  normal:{label:'Normal',minPlan:'standard',grid:1,lines:1,trees:1,treeSides:0},
  high:{label:'Yüksek',minPlan:'pro',grid:1.13,lines:.62,trees:.88,treeSides:1},
  ultra:{label:'Ultra',minPlan:'ultra',grid:1.24,lines:.32,trees:.76,treeSides:2},
  max:{label:'Max',minPlan:'max',grid:1.38,lines:0,trees:.66,treeSides:3},
};
export const DETAIL_PLAN='ultra';
const planOrder=Object.keys(PLANS);
export function allowsPlan(plan, minimum) {
  return Object.hasOwn(PLANS,minimum)&&planOrder.indexOf(plan)>=planOrder.indexOf(minimum);
}
