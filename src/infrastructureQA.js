const graph=[
  {id:'source',dependsOn:[]},
  {id:'topology',dependsOn:['source']},
  {id:'shoreline',dependsOn:['topology']},
  {id:'roads',dependsOn:['shoreline','topology']},
  {id:'structures',dependsOn:['roads','shoreline']},
  {id:'geometry',dependsOn:['structures','roads']},
  {id:'export',dependsOn:['geometry']},
];

export function auditInfrastructure({source,layers,plan,roads,hydro,tunnels}) {
  const issues=[], counters={meshes:0,vertices:0,invalidMeshes:0};
  const record=(stage,code,count,severity='review',points=[])=>{
    if(count) issues.push({stage,code,count,severity,...(points.length?{points}:{})});
  };
  const {features}=source;
  record('source','elevation-unavailable',source.terrain.available===false?1:0);
  record('roads','roads-near-building-boundary',roads.maskedBuildings,'info');
  record('roads','roads-near-water-boundary',roads.maskedWater,'info');
  record('roads','road-patch-withheld',roads.clippingErrors);
  record('roads','marking-patch-withheld',roads.markingsSkipped,'info');
  record('shoreline','invalid-shoreline-surface',hydro.clippingErrors,'error');
  record('structures','inferred-bridge-support',plan.qa.inferred,'info');
  record('structures','invalid-bridge-surface',plan.qa.clippingErrors,'error');
  record('structures','bridge-clearance-review',plan.qa.conflicts,'review',plan.qa.examples);
  record('structures','bridge-approach-grade-review',plan.qa.gradeConflicts,'review',plan.qa.gradeExamples);
  record('structures','unverified-tunnel-portals',tunnels.unresolvedPortals,'review',tunnels.portalExamples);
  record('structures','invalid-tunnel-portal-cut',tunnels.clippingErrors,'error');
  for(const layer of Object.values(layers)) layer.traverse(mesh=>{
    if(!mesh.isMesh) return;
    counters.meshes++;
    const position=mesh.geometry.getAttribute('position');
    const indices=mesh.geometry.index;
    counters.vertices+=position?.count??0;
    const triangleCount=indices?.count??position?.count??0;
    const invalid=!position||triangleCount%3!==0||
      !position.array.every(Number.isFinite)||(indices&&!indices.array.every(index=>index<position.count));
    if(invalid) {
      counters.invalidMeshes++;
      if(counters.invalidMeshes<=8) issues.push({stage:'geometry',code:'invalid-mesh',severity:'error',mesh:mesh.name,count:1});
    }
  });
  const metrics={source:{roads:features.roads.length,buildings:features.buildings.length,water:features.water.length,
    inferredRoadWidths:features.roads.filter(road=>!road.width).length},
    topology:{ground:plan.roads.length,bridge:plan.qa.profiles+plan.plans.length,tunnels:tunnels.sections},
    shoreline:hydro,roads,structures:{...plan.qa,...tunnels},geometry:counters};
  const status=issues.some(issue=>issue.severity==='error')?'failed':issues.some(issue=>issue.severity==='review')?'review':'passed';
  const result=new Map();
  for(const node of graph) {
    const local=issues.filter(issue=>issue.stage===node.id);
    const upstream=node.dependsOn.map(id=>result.get(id).status);
    const failed=local.some(issue=>issue.severity==='error')||upstream.includes('failed');
    const review=local.some(issue=>issue.severity==='review')||upstream.includes('review');
    result.set(node.id,{...node,metrics:metrics[node.id]??{},status:failed?'failed':review?'review':'passed'});
  }
  return {schema:1,status,issues,nodes:[...result.values()]};
}
