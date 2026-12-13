import {checkFilmDuration,sampleTimes,observeFrame} from './filmIq.mjs';
function waitFor(video,success,action,signal){
 return new Promise((resolve,reject)=>{
  let timer;
  const clean=()=>{clearTimeout(timer);video.removeEventListener(success,ok);video.removeEventListener('error',bad);signal?.removeEventListener('abort',abort);};
  const ok=()=>{clean();resolve();},bad=()=>{clean();reject(new Error('Video could not be decoded.'));},abort=()=>{clean();reject(new Error('Analysis cancelled.'));};
  if(signal?.aborted){abort();return;}
  timer=setTimeout(bad,10000);video.addEventListener(success,ok,{once:true});video.addEventListener('error',bad,{once:true});signal?.addEventListener('abort',abort,{once:true});
  try{action();}catch(e){clean();reject(e);}
 });
}
export async function analyzeFilmClips(clips,{hand='right',signal,onProgress=()=>{}}={}){
 if(!clips.length||clips.length>10)throw new Error('Select one to ten clips.');
 const tf=await import('@tensorflow/tfjs');
 await import('@tensorflow/tfjs-backend-webgl');
 const pose=await import('@tensorflow-models/pose-detection');
 if(!tf.getBackend()){try{await tf.setBackend('webgl');}catch{await tf.setBackend('cpu');}}
 await tf.ready();
 if(signal?.aborted)throw new Error('Analysis cancelled.');
 const model=await pose.createDetector(pose.SupportedModels.MoveNet,{modelType:pose.movenet.modelType.MULTIPOSE_LIGHTNING,enableTracking:false,enableSmoothing:false});
 const results=[];
 try{
 for(let i=0;i<clips.length;i++){
  if(signal?.aborted)throw new Error('Analysis cancelled.');
  const clip=clips[i],video=document.createElement('video'),url=URL.createObjectURL(clip.blob);
  video.muted=true;video.playsInline=true;video.preload='auto';
  try{
   await waitFor(video,'loadeddata',()=>{video.src=url;video.load();},signal);
   checkFilmDuration(video.duration);
   const canvas=document.createElement('canvas'),scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));
   canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
   const context=canvas.getContext('2d');if(!context)throw new Error('Frame processing unavailable.');
   const times=sampleTimes(video.duration),observations=[];
   for(const time of times){
    if(signal?.aborted)throw new Error('Analysis cancelled.');
    if(Math.abs(video.currentTime-time)>.001)await waitFor(video,'seeked',()=>{video.currentTime=time;},signal);
    context.drawImage(video,0,0,canvas.width,canvas.height);
    const obs=observeFrame(await model.estimatePoses(canvas),time,hand);
    if(obs)observations.push(obs);
   }
   results.push({id:clip.id,sampled:times.length,observations});
  }catch(e){if(signal?.aborted)throw e;results.push({id:clip.id,sampled:0,observations:[],error:e.message||'Clip could not be analyzed.'});}
  finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
  onProgress(i+1,clips.length);
 }
 return results;
 }finally{model.dispose();}
}
