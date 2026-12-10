import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTrainerReport,trainerReportLines} from '../src/lib/trainerReport.mjs';
const zones=[{id:'paint',label:'Paint',pts:2},{id:'wing',label:'Wing',pts:3},{id:'free-throw',label:'Free throw',pts:1}];
const shots=(zone_id,made,n)=>Array.from({length:n},()=>({zone_id,made}));
const game=(id,shot_logs,extra={})=>({id,type:'game',tracker_status:'completed',coverage_confirmed:true,shot_logs,game_stats:{},...extra});
test('cumulative report uses weighted attempts, excludes active games/practice and duplicate games',()=>{
 const a=game('a',shots('paint',true,1)),b=game('b',shots('paint',false,9));
 const r=buildTrainerReport([a,b,a,game('c',shots('paint',true,10),{type:'practice'}),game('d',[],{tracker_status:'active'})],zones);
 assert.equal(r.games,2);assert.equal(r.totals.fgm,1);assert.equal(r.totals.fga,10);assert.equal(r.splits[0].pct,10);
 assert.equal(r.priorities.length,0);assert.equal(r.splits[2].pct,null);
});
test('enough attempts trigger evidence-based drills; ledger free throws not counted twice',()=>{
 const games=['a','b','c'].map(id=>game(id,[...shots('paint',false,10),...shots('free-throw',true,5)],{game_stats:{ft_total:5,ft_made:5}}));
 const r=buildTrainerReport(games,zones);
 assert.equal(r.totals.fta,15);assert.equal(r.totals.pts,15);
 assert.ok(r.priorities.some(p=>p.title==='Two-pointers consistency'));
 assert.ok(r.strengths.some(s=>s.includes('Free throws')));
 assert.ok(trainerReportLines(r).join(' ').includes('3 of 3'));
});
test('unknown outcomes excluded, absent attempts are not zero percent',()=>{
 const r=buildTrainerReport([game('a',[{zone_id:'paint',made:null}],{coverage_confirmed:false})],zones);
 assert.equal(r.invalid,1);assert.equal(r.splits[0].pct,null);assert.equal(r.confirmed,0);
});
