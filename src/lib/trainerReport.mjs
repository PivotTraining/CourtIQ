import { buildSessionReport } from './sessionReport.mjs';

const rate=(m,a)=>a?100*m/a:null;
const fmt=n=>n===null?'Not recorded':n.toFixed(1)+'%';
const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
export function buildTrainerReport(sessions=[],zones=[]){
  const seen=new Set();
  const games=sessions.filter(s=>{
    if(s.type!=='game'||s.tracker_status==='active'||!s.id||seen.has(s.id))return false;
    seen.add(s.id);return true;
  });
  const rows=games.map(s=>buildSessionReport((s.shot_logs||[]).filter(x=>typeof x?.made==='boolean'),s.game_stats||{},zones));
  const confirmed=games.filter(s=>s.coverage_confirmed===true&&s.tracker_status==='completed').length;
  const totals=Object.fromEntries(['pts','fgm','fga','twoMade','twoAttempts','threeMade','threeAttempts','ftm','fta','unknownShots'].map(k=>[k,sum(rows,k)]));
  const box=Object.fromEntries(['ast','reb','stl','blk','to','pf'].map(k=>[k,rows.reduce((n,r)=>n+r.box[k],0)]));
  const splits=[
    ['Field goals',totals.fgm,totals.fga],['Two-pointers',totals.twoMade,totals.twoAttempts],
    ['Three-pointers',totals.threeMade,totals.threeAttempts],['Free throws',totals.ftm,totals.fta]
  ].map(([label,made,attempts])=>({label,made,attempts,pct:rate(made,attempts)}));
  const byZone=zones.filter(z=>z.pts!==1).map(z=>{
    const matches=rows.flatMap(r=>r.zones.filter(x=>x.id===z.id));
    const made=sum(matches,'made'),attempts=sum(matches,'attempts');
    return {id:z.id,label:z.label,made,attempts,pct:rate(made,attempts)};
  }).filter(z=>z.attempts>0);
  const priorities=[],strengths=[];
  if(games.length>=3){
    const drills={
      'Two-pointers':'Practice game-speed finishing with both hands, footwork and contact balance. Log 30 quality attempts per workout.',
      'Three-pointers':'Practice catch-and-shoot and relocation threes at game speed; track makes out of 50 attempts.',
      'Free throws':'Use a repeatable routine; track five sets of 10 free throws each workout.'
    };
    for(const s of splits.slice(1)){
      const min=s.label==='Free throws'?15:20;
      const target=s.label==='Free throws'?65:s.label==='Three-pointers'?30:45;
      if(s.attempts<min)continue;
      const evidence=s.label+': '+s.made+'/'+s.attempts+' ('+fmt(s.pct)+')';
      if(s.pct<target)priorities.push({title:s.label+' consistency',evidence,action:drills[s.label],weight:s.attempts-s.made});
      else strengths.push(evidence+' (meets report review trigger)');
    }
    const zone=byZone.filter(z=>z.attempts>=10&&z.pct<35).sort((a,b)=>(b.attempts-b.made)-(a.attempts-a.made))[0];
    if(zone)priorities.push({title:'Shot-location review: '+zone.label,evidence:zone.made+'/'+zone.attempts+' ('+fmt(zone.pct)+')',action:'Review film for shot quality and footwork in this zone. Track 30 game-speed attempts from this area.',weight:zone.attempts-zone.made});
    if(confirmed>=3&&confirmed===games.length&&box.to>=6&&box.to>box.ast)priorities.push({title:'Ball security and decisions',evidence:box.to+' recorded turnovers / '+box.ast+' assists',action:'Review turnover clips; practice pressure handling, passing reads and decision-making. Track turnover causes, not just totals.',weight:box.to});
  }
  const dates=games.map(g=>g.date).filter(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const invalid=games.reduce((n,g)=>n+(g.shot_logs||[]).filter(x=>typeof x?.made!=='boolean').length,0);
  return {games:games.length,confirmed,dates:dates.length?[dates[0],dates.at(-1)]:[],totals,box,splits,byZone,
    invalid,priorities:priorities.sort((a,b)=>b.weight-a.weight).slice(0,3),strengths,
    coverageNote:'Recorded events only; untracked events are not zeros. '+confirmed+' of '+games.length+' games have confirmed full-game coverage. Recommendations are coaching review prompts, not age-based benchmarks or a diagnosis of technique.',
    sampleNote:'At least 3 games and 20 two/three-point attempts, 15 free throws or 10 attempts in a zone are required for the respective shooting prompts. Review cutoffs: 45% 2PT, 30% 3PT, 65% FT, 35% zone; these are editable coaching heuristics, not population norms.'};
}
export function trainerReportLines(r){
  const avg=n=>r.games?(n/r.games).toFixed(1):'—';
  return [
    'Games: '+r.games+(r.dates.length?' | '+r.dates.join(' to '):''),
    'Recorded averages per game: '+avg(r.totals.pts)+' PTS | '+avg(r.box.reb)+' REB | '+avg(r.box.ast)+' AST',
    avg(r.box.stl)+' STL | '+avg(r.box.blk)+' BLK | '+avg(r.box.to)+' TO',
    ...r.splits.map(s=>s.label+': '+s.made+'/'+s.attempts+' ('+fmt(s.pct)+')'),
    'TRAINING PRIORITIES',
    ...(r.priorities.length?r.priorities.flatMap((p,i)=>[(i+1)+'. '+p.title,p.evidence,p.action]):['No specific priority triggered from the available sample. Collect more complete games and review film with the trainer.']),
    'POSITIVE INDICATORS',
    ...(r.strengths.length?r.strengths:['No shooting split has met both the sample and review cutoff yet.']),
    'RECORDED SHOT ZONES',
    ...(r.byZone.length?r.byZone.map(z=>z.label+': '+z.made+'/'+z.attempts+' ('+fmt(z.pct)+')'):['No mapped field-goal attempts.']),
    'DATA & METHOD',r.coverageNote,r.sampleNote,
    'Excluded shot entries: '+r.invalid+' with unknown outcomes; '+r.totals.unknownShots+' with unknown zones.',
    'Trainer: adjust the next training block to the player’s role, age, minutes and game film; recheck the same metrics after the next 3–5 games.'
  ];
}
