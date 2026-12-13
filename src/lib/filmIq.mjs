import {poseMetrics} from './liveShootingAnalytics.mjs';
export const FILM_MAX_CLIPS=10;
export const FILM_MAX_SECONDS=60;
export const FILM_FOCUS=['Shooting mechanics','Defense','Decision-making','Ball handling','Overall performance'];
export function checkFilmDuration(duration){
  if(!Number.isFinite(duration)||duration<=0||duration>FILM_MAX_SECONDS)
    throw new Error('Choose a playable clip of 60 seconds or less. Trim longer clips in your video editor first.');
  return duration;
}
export function sampleTimes(duration){
  checkFilmDuration(duration);
  const n=Math.min(12,Math.max(1,Math.ceil(duration*2)));
  return Array.from({length:n},(_,i)=>(i+.5)*duration/n);
}
// Reject ambiguous frames; never infer identity from jersey, face or pose.
export function observeFrame(poses,time,hand='right'){
  const candidates=(poses||[]).filter(p=>(p.score??0)>=.25);
  if(candidates.length!==1)return null;
  const p=candidates[0];
  if((p.score??0)<.5)return null;
  const metric=poseMetrics(p.keypoints,hand);
  if(!metric.visible||metric.score<5)return null;
  return {time:Math.round(time*10)/10,elbow:metric.elbow,knee:metric.knee,wristHigh:metric.wristHigh};
}
export function summarizeFilm(rows,focus='Overall performance'){
  const observations=rows.flatMap(r=>r.observations||[]);
  const range=k=>{const a=observations.map(o=>o[k]).filter(Number.isFinite);return a.length>=3?{min:Math.min(...a),max:Math.max(...a),n:a.length}:null;};
  const visible=observations.length, sampled=rows.reduce((n,r)=>n+(r.sampled||0),0);
  const suggestions=focus==='Shooting mechanics'?['Compare the visible elbow and knee positions at similar moments; use slow playback to review set, release and landing.']:
    focus==='Defense'?['Review stance, closeouts and recovery with a coach; pose samples do not establish defensive positioning.']:
    focus==='Ball handling'?['Review changes of speed, hand control and protection of the ball during the tagged possessions.']:
    focus==='Decision-making'?['Pause before the decision and review teammates, defenders and available passing or shooting options.']:
    ['Compare repeatable movement positions across clips; review tagged possessions with a coach before prescribing drills.'];
  return {clips:rows.length,sampled,visible,elbow:range('elbow'),knee:range('knee'),suggestions,
    notes:rows.flatMap((r,i)=>(r.notes||[]).map(n=>({clip:i+1,...n}))),
    caveat:'Sampled 2D body positions, not verified shots, release angles, ball tracking, player identity or tactical judgments. Low-confidence and multi-person frames are excluded; a missed detection is still possible. Human review is required.'};
}
