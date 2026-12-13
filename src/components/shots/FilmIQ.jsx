"use client";
import {useEffect,useRef,useState} from 'react';
import {FILM_FOCUS,summarizeFilm} from '@/lib/filmIq.mjs';
import {downloadBlob} from '@/lib/browserDownload.mjs';
export default function FilmIQ({clips}){
 const [selected,setSelected]=useState([]),[jersey,setJersey]=useState(''),[focus,setFocus]=useState(FILM_FOCUS[0]),[hand,setHand]=useState('right'),[consent,setConsent]=useState(false),[solo,setSolo]=useState(false);
 const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),[result,setResult]=useState(null);
 const control=useRef(null);
 useEffect(()=>()=>control.current?.abort(),[]);
 const choices=clips.filter(c=>c?.blob).slice(0,100);
 const chosen=selected.map(id=>choices.find(c=>c.id===id)).filter(Boolean);
 function toggle(id){setResult(null);setSelected(old=>old.includes(id)?old.filter(x=>x!==id):old.length<10?[...old,id]:old);}
 async function run(){
  if(busy||!consent||!solo||!chosen.length||chosen.length>10)return;
  const abort=new AbortController();control.current=abort;setBusy(true);setResult(null);setStatus('Loading on-device pose model…');
  try{
   const {analyzeFilmClips}=await import('@/lib/filmIqBrowser.mjs');
   const rows=await analyzeFilmClips(chosen,{hand,signal:abort.signal,onProgress:(i,n)=>{if(!abort.signal.aborted)setStatus('Reviewed '+i+'/'+n+' clips');}});
   if(!abort.signal.aborted){setResult({rows,summary:summarizeFilm(rows,focus),focus,jersey});setStatus('Review complete. Check the timestamps against the footage.');}
  }catch(e){if(!abort.signal.aborted)setStatus(e.message||'Analysis unavailable.');}
  finally{if(control.current===abort&&!abort.signal.aborted)setBusy(false);}
 }
 function cancel(){control.current?.abort();setBusy(false);setStatus('Analysis cancelled.');}
 function exportReport(){
  if(!result)return;
  const {summary:s,rows}=result;
  const lines=['CourtIQ FilmIQ — on-device sampled pose review',result.jersey?'Athlete jersey (parent supplied): '+result.jersey:'Athlete identified by parent', 'Focus: '+result.focus, 'Usable frames: '+s.visible+'/'+s.sampled,...s.suggestions,s.caveat,...rows.flatMap((r,i)=>['Clip '+(i+1)+(r.error?': '+r.error:''),...r.observations.map(o=>o.time+'s: elbow '+(o.elbow??'—')+'°, knee '+(o.knee??'—')+'°')])];
  downloadBlob(new Blob([lines.join('\n')],{type:'text/plain'}),'courtiq-filmiq-review.txt');
 }
 return <details className="filmiq-panel"><summary>FilmIQ · On-device video review</summary>
  <p className="report-media-note">Select up to 10 clips, each 60 seconds or less. The pose model downloads separately; video frames stay on this device. Team footage can be reviewed manually, but automatic measurements require your athlete alone in frame.</p>
  <label>Jersey number (optional, for your report only)<input value={jersey} maxLength={5} disabled={busy} onChange={e=>{setJersey(e.target.value.replace(/[^0-9]/g,''));setResult(null);}}/></label>
  <label>Review focus<select value={focus} disabled={busy} onChange={e=>{setFocus(e.target.value);setResult(null);}}>{FILM_FOCUS.map(f=><option key={f}>{f}</option>)}</select></label>
  <label>Shooting side<select value={hand} disabled={busy} onChange={e=>{setHand(e.target.value);setResult(null);}}><option value="right">Right</option><option value="left">Left</option></select></label>
  <p>{chosen.length}/10 selected</p>
  {choices.map((c,i)=><label className="report-checkbox" key={c.id}><input type="checkbox" checked={selected.includes(c.id)} disabled={busy||(!selected.includes(c.id)&&selected.length>=10)} onChange={()=>toggle(c.id)}/>Saved clip {i+1} · {(c.blob.size/1048576).toFixed(1)} MB</label>)}
  {!choices.length&&<p>Add clips above first.</p>}
  <label className="report-checkbox"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>I have permission to analyze this footage on this device.</label>
  <label className="report-checkbox"><input type="checkbox" checked={solo} disabled={busy} onChange={e=>setSolo(e.target.checked)}/>I reviewed the selected clips and my athlete is the only visible person. Jersey number is not automatic identification.</label>
  <div className="report-media-controls"><button type="button" disabled={busy||!consent||!solo||!chosen.length} onClick={run}>Analyze visible movement</button>{busy&&<button type="button" onClick={cancel}>Cancel</button>}</div>
  {status&&<p role="status">{status}</p>}
  {result&&<div className="report-insights"><h4>Combined film review</h4><p>{result.summary.visible} of {result.summary.sampled} sampled frames usable across {result.summary.clips} selected clips.</p>
    {!result.summary.visible&&<p>Insufficient visible evidence. Use a closer, isolated-athlete clip or manual review.</p>}
    {result.summary.elbow&&<p>Observed elbow range: {result.summary.elbow.min}–{result.summary.elbow.max}° ({result.summary.elbow.n} samples).</p>}
    {result.summary.knee&&<p>Observed knee range: {result.summary.knee.min}–{result.summary.knee.max}° ({result.summary.knee.n} samples).</p>}
    {result.summary.suggestions.map(s=><p key={s}>{s}</p>)}
    {result.rows.map((r,i)=><details key={r.id}><summary>Clip {i+1} · {r.observations.length} usable frames</summary>{r.error?<p>{r.error}</p>:r.observations.map(o=><p key={o.time}>{o.time}s · elbow {o.elbow??'—'}° · knee {o.knee??'—'}°</p>)}</details>)}
    <small>{result.summary.caveat}</small><button type="button" onClick={exportReport}>Download film review</button>
  </div>}
 </details>;
}
