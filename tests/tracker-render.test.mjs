import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as reports from '../src/lib/sessionReport.mjs';
import { findElement } from './helpers/reactHarness.mjs';

const require = createRequire(import.meta.url);
const { transform } = require('next/dist/build/swc');
async function loadComponent(path, dependencies = {}) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { code } = await transform(source, { filename: path, jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } });
  const compiledModule = { exports: {} };
  vm.runInNewContext(code, { module: compiledModule, exports: compiledModule.exports, require: name => {
    if (name.endsWith('.css')) return {};
    if (name in dependencies) return dependencies[name];
    return require(name);
  } });
  return compiledModule.exports;
}
const constants = await loadComponent('../src/lib/constants.js');
const utils = await loadComponent('../src/lib/utils.js');
const intelligence = await loadComponent('../src/lib/intelligence.js', { './constants': constants, './utils': utils, './sessionReport.mjs': reports });
const Icon = ({ name }) => React.createElement('span', { 'aria-hidden': true }, name);
const trackerModules = await loadComponent('../src/components/shots/CourtTrackerView.jsx', {
  '@/components/ui/Icons': { __esModule: true, default: Icon }, '@/lib/constants': constants,
  '@/lib/utils': { getHeatColor: () => '#22c55e' },
});
const Tracker = trackerModules.default;
const StatInputs = trackerModules.StatInputs;
const Report = (await loadComponent('../src/components/shots/AdvancedSessionReport.jsx', {
  '@/lib/constants': constants, '@/lib/sessionReport.mjs': reports,
  './SocialReportCard': { __esModule: true, default: () => null },
  './SessionVideo': { __esModule: true, default: () => null },
  '@/lib/browserDownload.mjs': { downloadBlob: noopDownload },
})).default;
function noopDownload() {}
const noop = () => {};
const props = {
  sessionType: 'game', shots: [], selectedZone: null, selectZone: noop,
  gameStats: { ast: 0, reb: 0, stl: 0, blk: 0, to: 0, pf: 0, min: 0 }, updateStat: noop,
  saving: false, ending: false, tab: 'court', setTab: noop, darkMode: true, onToggleTheme: noop,
  courtTheme: 'tan', setCourtTheme: noop, undoCount: 0, undoLast: noop, endSession: noop, logShotAtZone: noop, logFreeThrow: noop,
};
const render = (component, values) => renderToStaticMarkup(React.createElement(component, values));

test('mounted court includes every keyboard-accessible zone and shared theme control', () => {
  const html = render(Tracker, props);
  assert.match(html, /role="dialog"/);
  assert.match(html, /Switch to light mode/);
  for (const zone of constants.COURT_ZONES.filter(zone => zone.pts !== 1)) assert.ok(html.includes(`aria-label="${zone.label},`), zone.id);
  assert.match(html, /Made FT/);
  assert.doesNotMatch(html, /<select\b/, 'shot entry should not present a redundant location dropdown');
  assert.match(html, /Tap a court spot once to record a made shot/);
  assert.match(html, /data-shot-mode="made"[^>]*aria-pressed="true"/);
  assert.match(html, /data-shot-mode="missed"[^>]*aria-pressed="false"/);
  assert.match(html, /Add assist, current count 0/);
  const oneTap = render(Tracker, { ...props, darkMode: false });
  assert.match(oneTap, /Switch to dark mode/);
  assert.match(oneTap, /Top Key 3, 3 points, 0 made of 0; tap to record a made shot/);
  assert.doesNotMatch(oneTap, /Selected:/);
  assert.doesNotMatch(oneTap, /<select\b/);
  assert.doesNotMatch(oneTap, /Keep location/);
  assert.match(oneTap, />Made FT</);
});

test('every stat button sends its own exact stat key, never a neighboring one', () => {
  const stats = { ast: 2, reb: 3, stl: 4, blk: 5, to: 6, pf: 7 };
  const expected = [['ast','Assist'],['reb','Rebound'],['stl','Steal'],['blk','Block'],['to','Turnover'],['pf','Foul']];
  const received = [];
  const tree = StatInputs({stats, busy:false, compact:false,
    updateStat:(key,delta,label)=>{received.push([key,delta,label]);return true;}});
  for(const [key,label] of expected){
    const btn = findElement(tree,node=>node.type==='button'&&node.props?.['data-stat-key']===key);
    assert.ok(btn, `Missing stat button ${label}`);
    assert.equal(btn.props.type, 'button');
    assert.equal(btn.props.disabled, false);
    assert.match(btn.props['aria-label'],new RegExp(`Add ${label.toLowerCase()}`));
    assert.equal(btn.props.children[1].props.children,label);
    btn.props.onClick();
  }
  assert.deepEqual(received, expected.map(([key,label])=>[key,1,label]));
  const compact = StatInputs({stats, busy:false, compact:true, updateStat:()=>true});
  for(const key of ['ast','reb','stl','blk','to','pf'])
    assert.ok(findElement(compact,node=>node.type==='button'&&node.props?.['data-stat-key']===key));
  assert.ok(findElement(compact,node=>node.type==='button'&&node.props?.['data-stat-key']==='blk'),'Block must remain visible while logging shots');
  const steal=findElement(compact,node=>node.type==='button'&&node.props?.['data-stat-key']==='stl');
  assert.equal(steal.props.children[0].props.name,'hand','Steal must never appear locked');
  assert.equal(steal.props.children[1].props.children,'Steal');
  const locked = StatInputs({stats, busy:true, compact:true, updateStat:()=>true});
  assert.equal(findElement(locked,node=>node.props?.['data-stat-key']==='stl').props.disabled,true);
});

test('stat feedback is displayed only for locally accepted actions', async () => {
  const view = await readFile(new URL('../src/components/shots/CourtTrackerView.jsx', import.meta.url),'utf8');
  assert.match(view, /if \(accepted === true\) setLastStat/);
  assert.match(view, /role="status" aria-live="polite"/);
  assert.match(view, /updateStat=\{recordStat\}/);
  const legacy = await readFile(new URL('../src/components/shots/ShotLogger.jsx', import.meta.url),'utf8');
  assert.match(legacy,/setUndoStack\([^\n]*type: "stat", key, delta[^\n]*\n\s*return true;/);
});

test('saving locks stat and shooting controls and box score exposes actual minutes', () => {
  const html = render(Tracker, { ...props, saving: true });
  assert.match(html, /class="tracker-result" data-tone="green" aria-label="Record a made free throw" disabled=""/);
  assert.match(html, /class="tracker-stat-input" data-tone="green" data-stat-key="ast" disabled=""/);
  const box = render(Tracker, { ...props, tab: 'stats' });
  assert.match(box, /Add one minute/);
  assert.match(box, /Subtract one minute/);
  assert.match(box, /Minutes played/);
});

test('actual report render exposes splits and honest undefined values', () => {
  const html = render(Report, { shots: [{ zone_id: 'top-key-3', made: true }, { zone_id: 'free-throw', made: true }], gameStats: { ft_made: 1, ft_total: 1 }, sessionType: 'game' });
  assert.match(html, /1 FG attempts · 1 FT attempts/);
  assert.match(html, /150.0%/); // eFG can legitimately exceed 100%.
  assert.match(html, /Export CSV/);
  assert.match(html, /ratio undefined/);
  assert.match(html, /Record minutes to calculate/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test('viewport containment and scoped dark neon styles are explicit layout contracts', async () => {
  const css = await readFile(new URL('../src/components/shots/tracker.css', import.meta.url), 'utf8');
  assert.match(css, /height: 100dvh/);
  assert.match(css, /\.tracker-content \{[^}]*min-height: 0;[^}]*overflow-y: auto/);
  assert.match(css, /aspect-ratio: 5 \/ 4/);
  assert.match(css, /calc\(\(100dvh - 360px\) \* 1.25\)/);
  assert.match(css, /html.dark \.tracker-result, html.dark \.tracker-stat-input/);
  assert.match(css, /width: 44px; height: 44px; min-height: 44px/);
});

test('season and monthly per-game averages exclude practice and do not double-count FT', () => {
  const created_at = new Date().toISOString();
  const sessions = [
    { type: 'game', created_at, shot_logs: [{ zone_id: 'paint', made: true }, { zone_id: 'free-throw', made: true }], game_stats: { ft_made: 1, ft_total: 1, ast: 2, min: 10 } },
    { type: 'game', created_at, shot_logs: Array.from({ length: 9 }, () => ({ zone_id: 'paint', made: false })), game_stats: {} },
    { type: 'practice', created_at, shot_logs: Array.from({ length: 100 }, () => ({ zone_id: 'top-key-3', made: true })), game_stats: { ast: 40, min: 60 } },
  ];
  const season = intelligence.computeSeasonStats(sessions);
  assert.equal(season.totalPts, 3);
  assert.equal(season.ppg, '1.5');
  assert.equal(season.apg, '1.0');
  assert.equal(season.fgPct, 10);
  assert.equal(season.totalShots, 10);
  assert.equal(season.practiceSessions, 1);
  const month = intelligence.computeTrends(sessions).current;
  assert.equal(month.ppg, '1.5');
  assert.equal(month.fgPct, 10);
  assert.equal(month.totalPts, 3);
  assert.equal(intelligence.computeCoachReport(sessions, {}).length, 0);
});


test('filming and stat court share workspace without blocking shot selection in portrait or landscape', async () => {
  const dock = React.createElement('section', { className: 'game-video-dock', 'aria-label': 'Live game recording' },
    React.createElement('button', { type: 'button' }, 'Record game'));
  const html = render(Tracker, { ...props, videoDock: dock });
  assert.match(html, /tracker-workspace tracker-workspace-video/);
  assert.match(html, /class="tracker-tracking-column"/);
  assert.ok(html.indexOf('Live game recording') < html.indexOf('aria-label="Shot location"'),
    'video renders as its own sibling, never overlaid on the court');
  assert.match(html, /aria-label="Shot location"/);
  assert.match(html, /aria-label="Stat inputs"/);
  assert.match(html, /aria-label="Tracking view"/);
  assert.match(html, /data-tone="green"/);
  const css=await readFile(new URL('../src/components/shots/tracker.css',import.meta.url),'utf8');
  const recordingCss=await readFile(new URL('../src/components/shots/game-tracker-recorder.css',import.meta.url),'utf8');
  assert.match(css,/\.tracker-workspace-video \.tracker-content\s*\{[^}]*overflow-y: auto;/);
  assert.match(css,/\.tracker-workspace\.tracker-workspace-video\s*\{[^}]*grid-template-columns: minmax\(0, 38%\) minmax\(0, 62%\)/);
  assert.match(recordingCss,/\.tracker-workspace-video > \.game-video-dock\s*\{[^}]*max-height: clamp\(118px, 23dvh, 178px\)/);
  assert.match(recordingCss,/\.game-video-live-controls \.game-video-camera\s*\{[^}]*height: clamp\(76px, 12dvh, 104px\)/);
  assert.match(recordingCss,/\.game-video-camera\[hidden\]\{display:none!important\}/);
});


test('Block is directly available alongside all six named live stats in Shot chart mode',()=>{
  const html=render(Tracker,{...props,tab:'court'});
  for(const [key,label] of [['ast','assist'],['reb','rebound'],['stl','steal'],['blk','block'],['to','turnover'],['pf','foul']]){
    assert.match(html,new RegExp('data-stat-key="'+key+'"'));
    assert.match(html,new RegExp('Add '+label+', current count 0'));
  }
  assert.match(html,/Live stats/);
  assert.doesNotMatch(html,/aria-label="Add block[^"]*"[^>]*disabled/);
});

test('prominent scoreboard stays outside both tracking views and uses recorded points', () => {
  const shots=[{zone_id:'paint',made:true},{zone_id:'top-key-3',made:true},{zone_id:'paint',made:false}];
  const freeThrows=[{made:true},{made:false}];
  for(const tab of ['court','stats']){
    const html=render(Tracker,{...props,tab,shots,freeThrows});
    assert.match(html,/aria-label="6 player points"/);
    assert.ok(html.indexOf('tracker-score-summary')<html.indexOf('tracker-content'));
    assert.equal((html.match(/aria-label="Live player totals"/g)||[]).length,1);
    assert.match(html,/PLAYER PTS/);
  }
  assert.match(render(Tracker,props),/aria-label="0 player points"/);
  const afterUndo=render(Tracker,{...props,liveTotals:{pts:3,fgm:1,fga:2,ftm:1,fta:2},syncStatus:{className:'tracker-sync-pending',label:'1 queued'}});
  assert.match(afterUndo,/aria-label="3 player points"/);
  assert.match(afterUndo,/1 queued/);
  assert.match(render(Tracker,{...props,syncStatus:{className:'tracker-sync-warning',label:'Sync conflict'}}),/Sync conflict/);
});
