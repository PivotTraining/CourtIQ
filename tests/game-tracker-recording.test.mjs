import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadComponent, reactHarness, findElement} from './helpers/reactHarness.mjs';
import * as recording from '../src/lib/formIqRecording.mjs';

async function fixture({saved=null, fail=false, recorderSupported=true, neverPlay=false, pendingCamera=false, deferredStop=false}={}) {
  const h=reactHarness(), writes=[],busy=[],downloads=[],stopped=[],deferred=[];
  let fakeTime=100, tick=null;
  let allowCamera;
  const waitForCamera=new Promise(resolve=>{allowCamera=resolve;});
  const stream={getTracks(){return [{stop(){stopped.push('camera');}}];}};
  const video={srcObject:null,muted:false,playsInline:false,
    play(){return neverPlay?new Promise(()=>{}):Promise.resolve();},pause(){}};
  class Recorder {
    static isTypeSupported(type){return recorderSupported && type.startsWith('video/mp4');}
    constructor(source,options){this.stream=source;this.mimeType=options.mimeType;this.state='inactive';}
    start(){this.state='recording';}
    requestData(){}
    stop(){
      this.state='inactive';
      const finish=()=>{
        this.ondataavailable?.({data:new Blob(['recorded-game'],{type:'video/mp4'})});
        this.onstop?.();
      };
      if(deferredStop)deferred.push(finish);else finish();
    }
  }
  const store={
    async get(){return saved;},
    async listSegments(){return [];},
    async putSegment(account,session,blob,meta){
      writes.push([account,session,blob,meta]);
      if(fail)throw new Error('Quota reached');
      return {id:'clip-'+writes.length,accountId:account,sessionId:session,blob,
        recordedAt:meta?.recordedAt,endedAt:meta?.endedAt,savedAt:new Date().toISOString(),segment:true};
    },
  };
  const {default: RecorderDock}=await loadComponent(
    new URL('../src/components/shots/GameTrackerRecorder.jsx',import.meta.url),
    {
      react:h.react,
      '@/lib/deviceVideo.mjs': {
        createDeviceVideoStore:()=>store,
        validateClip:blob=>{if(!blob || blob.type!=='video/mp4' || blob.size>104857600)throw new Error('Invalid video');},
      },
      '@/lib/formIqRecording.mjs':recording,
      '@/lib/browserDownload.mjs':{downloadBlob:(...args)=>downloads.push(args)},
      './FamilyCloudVideo':()=>null,
    },
    {
      navigator:{mediaDevices:{getUserMedia:async constraints=>{
        assert.equal(constraints.audio,false);
        return pendingCamera?waitForCamera:stream;
      }}},
      MediaRecorder:Recorder,
      Blob,performance:{now:()=>fakeTime},
      setInterval:callback=>{tick=callback;return 1;},clearInterval:()=>{},setTimeout:()=>2,clearTimeout:()=>{},
      URL:{createObjectURL:()=> 'blob:game-video',revokeObjectURL(){}},
      document:{hidden:false,addEventListener(){},removeEventListener(){}},
      window:{confirm:()=>true},
    },
  );
  h.render(RecorderDock,{accountId:'parent-1',sessionId:'session-1',playerName:'Player',
    onBusyChange:value=>busy.push(value),storeFactory:()=>store});
  await h.settle();
  const live=findElement(h.output,node=>node.type==='video'&&node.props?.['aria-label']==='Live game recording camera preview');
  assert.ok(live);live.props.ref.current=video;
  const consent=findElement(h.output,node=>node.type==='input'&&node.props.type==='checkbox');
  consent.props.onChange({target:{checked:true}});h.flush();
  const button=label=>findElement(h.output,node=>node.type==='button' &&
    [node.props.children].flat(Infinity).join('')===label);
  return {h,button,stream,video,writes,busy,downloads,stopped,allowCamera,
    advanceSeconds(value){fakeTime+=value*1000;tick?.();},
    completeDeferredStops(){const callbacks=deferred.splice(0);callbacks.forEach(run=>run());},
  };
}

test('in-game recording opens visible preview and captures silent clip while tracking session stays open',async()=>{
  const f=await fixture();
  assert.ok(f.button('● Record game'));
  await f.button('● Record game').props.onClick();await f.h.settle();
  assert.equal(f.video.srcObject,f.stream);
  assert.ok(f.button('■ Stop & save clip'));
  const view=findElement(f.h.output,node=>node.props?.['aria-label']==='What the camera is recording');
  assert.ok(view);
  assert.equal(view.props.hidden,false);
  f.button('■ Stop & save clip').props.onClick();
  await f.h.settle();
  assert.equal(f.writes.length,1,'video is saved under active account and game');
  assert.deepEqual(f.writes[0].slice(0,2),['parent-1','session-1']);
  assert.ok(f.button('Download selected clip backup'));
  assert.equal(f.busy.at(-1),false,'the parent can finish the game after the video save resolves');
  f.h.unmount();
  assert.ok(f.stopped.length>0,'leaving the tracker releases camera tracks');
});
test('failed device video save blocks game exit until retry or explicit backup acknowledgment',async()=>{
  const f=await fixture({fail:true});
  await f.button('● Record game').props.onClick();await f.h.settle();
  f.button('■ Stop & save clip').props.onClick();await f.h.settle();
  assert.equal(f.writes.length,1);
  assert.equal(f.busy.at(-1),true);
  assert.ok(f.button('Download unsaved clip'));
  f.button('Download unsaved clip').props.onClick();
  assert.equal(f.downloads.length,1);
  f.button('I backed up my clip. Continue').props.onClick();f.h.flush();
  assert.equal(f.busy.at(-1),false);
  f.h.unmount();
});
test('in-game view mounts game video outside court and stats conditional',async()=>{
  const view=await readFile(new URL('../src/components/shots/CourtTrackerView.jsx',import.meta.url),'utf8');
  const screen=await readFile(new URL('../src/components/shots/ReliableTracker.jsx',import.meta.url),'utf8');
  assert.match(view,/\{videoDock\}[\s\S]*tracker-tabs/);
  assert.match(screen,/GameTrackerRecorder/);
  assert.match(screen,/onBusyChange=\{setMediaBusy\}/);
  assert.match(screen,/if\(mediaBusy\).*Stop the game recording/);
  assert.match(screen,/snapshot\.session\.type==='game'/);
  assert.match(screen,/logShotAtZone=\{\(zoneId, made\) => entry/);
  assert.match(screen,/logFreeThrow=\{made =>/);
});

test('a stalled Safari video.play promise does not block recording or stat controls',async()=>{
  const f=await fixture({neverPlay:true});
  await f.button('● Record game').props.onClick();await f.h.settle();
  assert.equal(f.video.srcObject,f.stream);
  assert.ok(f.button('■ Stop & save clip'),'recording starts without awaiting video.play');
  f.button('■ Stop & save clip').props.onClick();await f.h.settle();
  assert.equal(f.writes.length,1);
  f.h.unmount();
});
test('cancel slow camera request releases a late arriving stream and restores controls',async()=>{
  const f=await fixture({pendingCamera:true});
  const connect=f.button('● Record game').props.onClick();
  f.h.flush();
  assert.ok(f.button('Cancel camera startup'));
  f.button('Cancel camera startup').props.onClick();
  f.h.flush();
  assert.ok(f.button('● Record game'),'user is allowed to try again');
  f.allowCamera(f.stream);
  await connect;await f.h.settle();
  assert.ok(f.stopped.length>0,'cancelled camera request releases late hardware stream');
  assert.equal(f.video.srcObject,null);
  f.h.unmount();
});
test('fast camera constraints, visible playback effect, and UI recovery are explicit',async()=>{
  const ui=await readFile(new URL('../src/components/shots/GameTrackerRecorder.jsx',import.meta.url),'utf8');
  const css=await readFile(new URL('../src/components/shots/game-tracker-recorder.css',import.meta.url),'utf8');
  assert.match(ui,/video:\{facingMode:\{ideal:cameraFace\}\},audio:false/);
  assert.doesNotMatch(ui,/width:\{ideal:|height:\{ideal:|frameRate:\{ideal:/);
  assert.match(ui,/rec\.start\(\)/);
  assert.match(ui,/playing=node\.play\(\)/);
  assert.doesNotMatch(ui,/await node\.play\(\)/);
  assert.match(ui,/state!=='preview' && state!=='recording'/);
  assert.match(ui,/Cancel camera startup/);
  assert.match(ui,/requestRef\.current/);
  assert.match(css,/\.game-video-camera\[hidden\]\{display:none!important\}/);
});

test('unsupported recorder fails before requesting camera or showing a stalled spinner',async()=>{
  const f=await fixture({recorderSupported:false});
  await f.button('● Record game').props.onClick();f.h.flush();
  const errors=findElement(f.h.output,node=>node.props?.role==='alert');
  assert.ok(errors);
  assert.match([errors.props.children].flat(Infinity).join(''),/cannot record live MP4\/WebM/);
  assert.equal(f.video.srcObject,null);
  assert.equal(f.busy.length,0);
  f.h.unmount();
});

test('landscape game tracking uses independently scrollable camera and stat columns',async()=>{
  const css=await readFile(new URL('../src/components/shots/tracker.css',import.meta.url),'utf8');
  const view=await readFile(new URL('../src/components/shots/CourtTrackerView.jsx',import.meta.url),'utf8');
  assert.match(view,/tracker-workspace-video/);
  assert.match(view,/tracker-tracking-column/);
  assert.match(view,/\{videoDock\}/);
  assert.match(css,/@media \(orientation: landscape\) and \(max-height: 600px\)/);
  assert.match(css,/\.tracker-workspace\.tracker-workspace-video\s*\{/);
  assert.match(css,/grid-template-columns: minmax\(0, 43%\) minmax\(0, 57%\)/);
  assert.match(css,/\.tracker-workspace-video > \.game-video-dock\s*\{/);
  assert.match(css,/\.tracker-content\s*\{\s*flex: 1; min-height: 0; height: 100%;/);
  assert.match(css,/touch-action: pan-y/);
  assert.match(css,/-webkit-overflow-scrolling: touch/);
});

test('game recording saves separate timestamped clips and preserves previous footage',async()=>{
  const f=await fixture();
  await f.button('● Record game').props.onClick();await f.h.settle();
  f.button('■ Stop & save clip').props.onClick();await f.h.settle();
  assert.equal(f.writes.length,1);
  f.button('● Record game').props.onClick();f.h.flush();
  f.button('■ Stop & save clip').props.onClick();await f.h.settle();
  assert.equal(f.writes.length,2);
  const review=findElement(f.h.output,node=>node.type==='summary' && [node.props.children].flat(Infinity).join('').startsWith('Saved on this device'));
  assert.ok(review);
  assert.equal([review.props.children].flat(Infinity).join(''),'Saved on this device · 2 clips · Tap to review or download');
  assert.ok(f.writes.every(row=>typeof row[3].recordedAt==='string'));
  f.h.unmount();
});
test('clip timeline is available on game-recording preview and saved session',async()=>{
  const source=await readFile(new URL('../src/components/shots/GameTrackerRecorder.jsx',import.meta.url),'utf8');
  const report=await readFile(new URL('../src/components/shots/SessionVideo.jsx',import.meta.url),'utf8');
  assert.match(source,/events\.filter\(event=>\['shot','stat'\]/);
  assert.match(source,/Date\.parse\(event\.payload\.recorded_at\)/);
  assert.match(source,/stopRecording\(true\)/);
  assert.match(source,/startCapture\(\)/);
  assert.match(report,/store\.listSegments\?\.\(accountId,sessionId\)/);
  assert.match(report,/removeSegment\(accountId,sessionId,id\)/);
});


test('live game recording continues with video preview hidden so the court can fill the screen',async()=>{
  const f=await fixture();
  await f.button('● Record game').props.onClick();
  await f.h.settle();
  assert.ok(f.button('Hide preview'));
  f.button('Hide preview').props.onClick();
  f.h.flush();
  let view=findElement(f.h.output,node=>node.props?.['aria-label']==='What the camera is recording');
  assert.equal(view.props.hidden,true,'camera preview can collapse without stopping the stream');
  assert.ok(f.button('■ Stop & save clip'),'stop recording remains available');
  assert.equal(f.video.srcObject,f.stream,'camera stream stays attached for MediaRecorder');
  f.button('Show preview').props.onClick();
  f.h.flush();
  view=findElement(f.h.output,node=>node.props?.['aria-label']==='What the camera is recording');
  assert.equal(view.props.hidden,false);
  f.button('■ Stop & save clip').props.onClick();
  await f.h.settle();
  assert.equal(f.writes.length,1,'video still saves after preview was temporarily hidden');
  f.h.unmount();
});


test('recording automatically saves a complete local clip every 30 seconds and resumes recording',async()=>{
  const f=await fixture();
  await f.button('● Record game').props.onClick();await f.h.settle();
  f.advanceSeconds(30);
  await f.h.settle();
  assert.equal(f.writes.length,1,'the first 30 seconds are committed without pressing Stop');
  assert.ok(f.button('■ Stop & save clip'),'filming resumes after device save');
  f.button('■ Stop & save clip').props.onClick();await f.h.settle();
  assert.equal(f.writes.length,2,'second saved clip remains separate');
  f.h.unmount();
});

test('recording stopped by leaving the tracker still persists its last completed segment',async()=>{
  const f=await fixture({deferredStop:true});
  await f.button('● Record game').props.onClick();await f.h.settle();
  f.h.unmount();
  f.completeDeferredStops();
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(f.writes.length,1,'local write must outlive the React recorder view');
  assert.deepEqual(f.writes[0].slice(0,2),['parent-1','session-1']);
});

test('game-film UI explains automatic device saves, download backup and visible saved clips',async()=>{
  const file=await readFile(new URL('../src/components/shots/GameTrackerRecorder.jsx',import.meta.url),'utf8');
  assert.match(file,/const RECORDING_LIMIT_SECONDS = 30/);
  assert.match(file,/about every 30 seconds/);
  assert.match(file,/<details className="game-video-saved">/);
  assert.doesNotMatch(file,/game-video-saved" open/, "saved clip review defaults to collapsed");
  assert.ok(file.includes("const mustShow = state !== 'idle' || !!cameraRef.current || !!pending || !!error"));
  assert.match(file,/Download selected clip backup/);
  assert.doesNotMatch(file,/if\(!aliveRef\.current\)return;\s*setState\('saving'\)/);
});
