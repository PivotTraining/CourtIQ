"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { createDeviceVideoStore, validateClip, clipKey, MAX_SESSION_UPLOADS } from '@/lib/deviceVideo.mjs';
import { downloadBlob } from '@/lib/browserDownload.mjs';
import FamilyCloudVideo from './FamilyCloudVideo';
import FilmIQ from './FilmIQ';
import {checkFilmDuration} from '@/lib/filmIq.mjs';
import './report-media.css';

function GameFilmSegment({clip,index,onDelete,onSelect,busy}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const next=URL.createObjectURL(clip.blob);setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[clip]);
  const extension=clip.blob.type==='video/webm'?'webm':clip.blob.type==='video/quicktime'?'mov':'mp4';
  return <article className="report-media-segment">
    <h4>Game clip {index+1} · {new Date(clip.recordedAt||clip.savedAt).toLocaleTimeString()} · {(clip.blob.size/1048576).toFixed(1)} MB</h4>
    {url&&<video src={url} controls playsInline preload="metadata" aria-label={`Game film clip ${index+1}`}/>}
    <div className="report-media-controls">
      <button type="button" onClick={()=>downloadBlob(clip.blob,`courtiq-game-clip-${index+1}.${extension}`)}>Download game clip</button>
      {onSelect&&<button type="button" disabled={busy} onClick={()=>onSelect(clip.id)}>Select for family backup</button>}
      <button type="button" disabled={busy} onClick={()=>onDelete(clip.id)}>Delete clip from this device</button>
    </div>
  </article>;
}

export default function SessionVideo({accountId,sessionId,sessionType='game'}) {
  // Switching accounts/sessions must unmount the previous clip UI, including its
  // pending save callbacks. Never reuse an alive flag for a different owner.
  return <DeviceSessionVideo key={clipKey(accountId,sessionId)} accountId={accountId} sessionId={sessionId} sessionType={sessionType} />;
}

export function DeviceSessionVideo({accountId,sessionId,sessionType='game'}) {
  const store=useMemo(()=>createDeviceVideoStore(),[]);
  const [record,setRecord]=useState(null),[segments,setSegments]=useState([]),[url,setUrl]=useState(''),[consent,setConsent]=useState(false);
  const [open,setOpen]=useState(false),[selected,setSelected]=useState(null);
  const savingRef=useRef(false);
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const alive=useRef(false),cameraInput=useRef(null),libraryInput=useRef(null);
  useEffect(()=>{
    alive.current=true;let current=true;setBusy(true);setRecord(null);setSegments([]);setError('');setConsent(false);
    Promise.all([store.get(accountId,sessionId),
      store.listSegments?.(accountId,sessionId)||Promise.resolve([])])
      .then(([value,parts])=>{if(current){setRecord(value);setSegments(parts);}})
      .catch(err=>{if(current)setError(err.message);})
      .finally(()=>{if(current)setBusy(false);});
    return()=>{current=false;alive.current=false;};
  },[accountId,sessionId,store]);
  useEffect(()=>{
    if(!record){setUrl('');return;}
    const next=URL.createObjectURL(record.blob);setUrl(next);return()=>URL.revokeObjectURL(next);
  },[record]);
  async function save(event) {
    const files=Array.from(event.target.files||[]);event.target.value='';
    if(!files.length||!consent||busy||savingRef.current)return;
    const slots=MAX_SESSION_UPLOADS-(record?1:0)-segments.filter(clip=>clip.source==='upload').length;
    if(files.length>slots){setError('Select no more than '+Math.max(0,slots)+' additional clips. Existing clips are unchanged.');return;}
    savingRef.current=true;setBusy(true);setError('');setMessage('');
    let savedCount=0;
    try {
      for(const file of files){
      validateClip(file);
      // Probe browser playback before adding a new clip; never replace existing footage.
      const video=document.createElement('video'),probe=URL.createObjectURL(file);
      try {
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(new Error('Could not read this video. Try an MP4 or WebM encoded for browser playback.')),10000);
          video.onloadedmetadata=()=>{clearTimeout(timer);try{checkFilmDuration(video.duration);resolve();}catch(error){reject(error);}};video.onerror=()=>{clearTimeout(timer);reject(new Error('This browser cannot play the selected video. Existing clips were kept.'));};video.preload='metadata';video.src=probe;
        });
      } finally {video.removeAttribute('src');video.load();URL.revokeObjectURL(probe);}
      if(!alive.current)return;
      const saved=await store.putSegment(accountId,sessionId,file,{source:'upload'});
      savedCount++;
      if(alive.current)setSegments(parts=>[...parts,saved]);
      if(!alive.current)return;
      }
      if(alive.current)setMessage(savedCount+' clip(s) saved on this device. Download backups to keep them.');
    } catch(err){if(alive.current)setError((savedCount?savedCount+' clip(s) saved before the next file failed. ':'')+(err.message || 'Video save failed. Existing clips were kept.'));}
    finally{savingRef.current=false;if(alive.current)setBusy(false);}
  }
  async function remove() {
    if(!window.confirm('Delete the video copy stored on this device? This cannot be undone here. Download a backup first. Your stats and original file will not be deleted.'))return;
    setBusy(true);setError('');
    try{await store.remove(accountId,sessionId);if(alive.current){setRecord(null);setMessage('Device copy deleted. Stats and the original file were not changed.');}}
    catch(err){if(alive.current)setError(err.message);}
    finally{if(alive.current)setBusy(false);}
  }
  async function deleteSegment(id){
    if(!window.confirm('Delete this local game video segment? Download its backup first. Stats will not be removed.'))return;
    setBusy(true);setError('');
    try{
      await store.removeSegment(accountId,sessionId,id);
      if(alive.current){setSegments(parts=>parts.filter(clip=>clip.id!==id));setMessage('Only the selected local video segment was deleted.');}
    }catch(err){if(alive.current)setError(err.message);}
    finally{if(alive.current)setBusy(false);}
  }
  const extension=record?.blob.type==='video/webm'?'webm':record?.blob.type==='video/quicktime'?'mov':'mp4';
  const attachedCount=(record?1:0)+segments.filter(clip=>clip.source==='upload').length;
  const localClip=selected==='legacy'?record:segments.find(clip=>clip.id===selected)||null;
  return <details className="report-media report-media-collapsible" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Game footage <span>{(record?1:0)+segments.length} saved · optional</span></summary>
    <div className="report-media-controls"><button type="button" disabled={!consent||busy||attachedCount>=MAX_SESSION_UPLOADS} onClick={()=>cameraInput.current?.click()}>Record clip</button><button type="button" disabled={!consent||busy||attachedCount>=MAX_SESSION_UPLOADS} onClick={()=>libraryInput.current?.click()}>Add clips ({attachedCount}/{MAX_SESSION_UPLOADS})</button></div>
    <label className="report-checkbox"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/>I have permission to store this footage, including people shown.</label>
    <input ref={cameraInput} aria-label="Record session video" type="file" accept="video/*" capture="environment" disabled={!consent||busy} onChange={save} style={{display:'none'}}/>
    <input ref={libraryInput} aria-label="Choose session video" type="file" multiple accept="video/mp4,video/webm,video/quicktime" disabled={!consent||busy} onChange={save} style={{display:'none'}}/>
    <details className="report-media-info"><summary>Storage &amp; privacy</summary>
      <p className="report-media-note">Up to 10 attached clips of 60 seconds or less per session, plus separately recorded game segments. Each clip must be at most 100 MB; all local videos share the 250 MB account device limit. Browser storage can be cleared or evicted and is not encrypted by CourtIQ. Avoid shared devices and download backups. Clips are not automatically cloud-synced or analyzed. FilmIQ analysis requires a separate opt-in. The device camera may open when recording. Family backup is separate and optional.</p>
    </details>
    {url&&<><video controls playsInline preload="metadata" src={url} onError={()=>setError('This clip cannot play in this browser. Download it and try another compatible player.')}/><p className="report-media-note">Saved locally · {(record.blob.size/1024/1024).toFixed(1)} MB</p><div className="report-media-controls"><button disabled={busy} onClick={()=>{try{downloadBlob(record.blob,`courtiq-session-video.${extension}`);}catch{setError('Video download did not start. Please try again.');}}}>Download video</button><button disabled={busy} onClick={()=>setSelected("legacy")}>Select for family backup</button><button disabled={busy} onClick={remove}>Delete device copy</button></div></>}
    {segments.length>0&&<div className="report-media-segments"><h3>Saved game film · {segments.length} {segments.length===1?'clip':'clips'}</h3>
      {segments.map((clip,index)=><GameFilmSegment key={clip.id} clip={clip} index={index}
        onDelete={deleteSegment} onSelect={sessionType==='game'?setSelected:undefined} busy={busy}/>)}
    </div>}
    {open&&sessionType==='game'&&<FilmIQ clips={[...(record?[record]:[]),...segments]}/>}
    {sessionType==='game'&&<><p className="report-media-note">{localClip?'Clip selected for optional family backup.':'Select a saved clip to back it up for family.'}</p><FamilyCloudVideo sessionId={sessionId} localClip={localClip}/></>}
    {busy&&<p role="status">Checking device video storage…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  </details>;
}
