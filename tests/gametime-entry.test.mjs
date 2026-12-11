import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { loadComponent, reactHarness, findElement } from './helpers/reactHarness.mjs';
import { BILLING_PLANS } from '../src/lib/billingPolicy.mjs';
import { FREE_STARTER } from '../src/lib/starterPolicy.mjs';
const base = new URL('../src/components/', import.meta.url);
const Empty = () => null;

test('Gametime is an accessible large labeled action, not an unlabeled plus or a training link', async () => {
  const { default: Action } = await loadComponent(new URL('GametimeAction.jsx', base), { './ui/Icons': Empty });
  let launches = 0;
  const h = reactHarness();
  h.render(Action, { onStart: () => launches++ });
  const button = findElement(h.output, node => node.type === 'button');
  assert.equal(button.props['aria-label'], 'GAMETIME — Record stats');
  button.props.onClick(); assert.equal(launches, 1);
  const html = renderToStaticMarkup(React.createElement(Action, { onStart() {} }));
  assert.match(html, /GAMETIME/); assert.match(html, /Record stats/);
  const css = await readFile(new URL('gametime-action.css', base), 'utf8');
  assert.match(css, /min-height:60px/); assert.match(css, /focus-visible/);
});

async function shellFixture(screen = 'home', billingEnabled = false) {
  const h = reactHarness(), routes = [];
  const app = { screen, playerId: 'child-one', setScreen: route => routes.push(route), player: { name: 'Sample Player' }, refreshData: async () => {}, isTeamIQ: false };
  const CourtHome = () => null, Gametime = () => null, Logger = () => null, Overview = () => null, Billing = () => null, Picker = () => null;
  const deps = { react: h.react, '@/context/AppContext': { useApp: () => app },
    '@/lib/useThemePreference': { useThemePreference: () => [false, () => {}] },
    '@/lib/firebase': { signOutUser: async () => {} }, '@/lib/utils': { getGreeting: () => 'Hello' },
    './ui/Icons': Empty, './GametimeAction': Gametime, './shots/ShotLogger': Logger, './shots/GametimeHome': CourtHome,
    './GymArrivalMonitor': Empty, './ErrorBoundary': ({ children }) => children,
    './billing/MembershipOverview': Overview, './billing/BillingScreen': Billing };
  for (const name of ['BottomNav', 'DesktopNav', 'dashboard/HomeDashboard', 'shots/ShotTracking', 'heatmap/HeatMapScreen',
    'journal/JournalScreen', 'train/TrainScreen', 'train/SkillsScreen', 'iq/IQScreen', 'auth/ProfileEditor', 'PlayerSwitcher',
    'gamelog/GameLogScreen', 'family/FamilyDashboard', 'settings/SettingsScreen', 'film/FilmLab', 'profile/DevelopmentProfile',
    'coach/CoachWorkspace', 'team/CoachWorkspace']) deps[`./${name}`] = Empty;
  deps['./PlayerSwitcher'] = Picker;
  const { default: Shell } = await loadComponent(new URL('Shell.jsx', base), deps, {
    process: { env: { NEXT_PUBLIC_COURTIQ_BILLING_ENABLED: billingEnabled ? 'true' : 'false' } },
    document: { addEventListener() {}, removeEventListener() {} }, setTimeout, clearTimeout,
  });
  h.render(Shell); h.flush();
  return { h, app, routes, Gametime, Logger, Overview, Billing, Picker, CourtHome };
}

test('sticky Gametime action stays available except on the deliberately focused IQ report', async () => {
  for (const screen of ['home', 'skills', 'iq', 'family', 'billing']) {
    const f = await shellFixture(screen);
    const header = findElement(f.h.output, node => node.type === 'header');
    const action = findElement(header, node => node.type === f.Gametime);
    assert.equal(header.props.style.position, 'sticky');
    if (screen === 'iq') {
      assert.equal(action, null, 'IQ should not repeat the large Gametime banner');
      f.h.unmount();
      continue;
    }
    assert.ok(action, screen);
    action.props.onStart(); f.h.flush();
    const logger = findElement(f.h.output, node => node.type === f.Logger);
    assert.ok(logger, screen); assert.equal(logger.props.quickStart, true); assert.deepEqual(f.routes, []);
    logger.props.onClose(); f.h.flush();
    assert.equal(findElement(f.h.output, node => node.type === f.Logger), null);
    f.h.unmount();
  }
});

test('VIP is discoverable with billing off and remains a non-transactional overview', async () => {
  const f = await shellFixture('billing');
  assert.ok(findElement(f.h.output, node => node.type === f.Overview));
  assert.equal(findElement(f.h.output, node => node.type === f.Billing), null);
  findElement(f.h.output, node => node.type === 'button' && node.props['aria-label'] === 'Profile menu').props.onClick({ stopPropagation() {} });
  f.h.flush();
  const vip = findElement(f.h.output, node => node.type === 'button' && node.props.children === 'VIP & membership');
  assert.ok(vip); vip.props.onClick(); assert.deepEqual(f.routes, ['billing']);
  f.h.unmount();
  const enabled = await shellFixture('billing', true);
  assert.ok(findElement(enabled.h.output, node => node.type === enabled.Billing));
  assert.equal(findElement(enabled.h.output, node => node.type === enabled.Overview), null); enabled.h.unmount();
});

test('membership overview uses configured proposals and clearly separates rollout from account entitlement', async () => {
  const { default: Overview } = await loadComponent(new URL('billing/MembershipOverview.jsx', base), {
    '@/lib/billingPolicy.mjs': { BILLING_PLANS }, '@/lib/starterPolicy.mjs': { FREE_STARTER }, Intl,
  }, { Intl });
  const html = renderToStaticMarkup(React.createElement(Overview));
  for (const text of ['$9', '$79', '$29', '$249', 'No card', 'No automatic charge', 'not your current account access',
    '0 saved games', '0 journal entries', '1 introductory training session', 'not in-app full-game recording']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<button|<input|<form|Continue to.*checkout|<a /);
});

test('desktop GAMETIME appears before scrolling links and VIP is available independently of activation', async () => {
  const Action = () => null, routes = [];
  const { default: Nav } = await loadComponent(new URL('DesktopNav.jsx', base), {
    '@/context/AppContext': { useApp: () => ({ screen: 'home', setScreen: value => routes.push(value), player: null }) },
    '@/components/ui/Icons': Empty, './GametimeAction': Action,
    '@/components/ui/BrandLogo': Empty,
  }, { process: { env: {} } });
  let launches = 0;
  const tree = Nav({ onStartSession: () => launches++ });
  const children = tree.props.children.flat();
  assert.ok(children.findIndex(node => node?.type === Action) < children.findIndex(node => node?.type === 'nav'));
  findElement(tree, node => node.type === Action).props.onStart(); assert.equal(launches, 1);
  const vip = findElement(tree, node => node.type === 'button' && renderToStaticMarkup(node).includes('VIP &amp; membership'));
  assert.ok(vip); vip.props.onClick(); assert.deepEqual(routes, ['billing']);
});

test('active child selector is visible across screens and switching child closes old-player tracker', async () => {
  for (const screen of ['home', 'skills', 'shots', 'gamelog']) {
    const f=await shellFixture(screen);
    const selector=findElement(f.h.output, node=>node.type==='button' && String(node.props?.['aria-label'] || '').startsWith('Switch player'));
    assert.ok(selector, screen);
    assert.match(JSON.stringify(selector.props.children),/Recording for/);
    selector.props.onClick();f.h.flush();
    assert.ok(findElement(f.h.output,node=>node.type===f.Picker));
    const picker=findElement(f.h.output,node=>node.type===f.Picker);
    picker.props.onClose();f.h.flush();
    const header=findElement(f.h.output,node=>node.type==='header');
    const gametime=findElement(header,node=>node.type===f.Gametime);
    if(gametime) {
      gametime.props.onStart();f.h.flush();
      assert.ok(findElement(f.h.output,node=>node.type===f.Logger));
      f.app.playerId='child-two';f.app.player={name:'Second Child'};
      f.h.render();f.h.flush();
      assert.equal(findElement(f.h.output,node=>node.type===f.Logger),null,'child switch must close any old logger');
    }
    f.h.unmount();
  }
});

test('default Gametime screen shows the ready court and starts only after a deliberate tap',async()=>{
  const f=await shellFixture('gametime');
  const ready=findElement(f.h.output,node=>node.type===f.CourtHome);
  assert.ok(ready);
  assert.equal(findElement(f.h.output,node=>node.type===f.Logger),null);
  assert.equal(findElement(f.h.output,node=>node.type===f.Gametime),null);
  ready.props.onStart();f.h.flush();
  const logger=findElement(f.h.output,node=>node.type===f.Logger);
  assert.ok(logger);assert.equal(logger.props.quickStart,true);
  logger.props.onClose();f.h.flush();
  assert.equal(findElement(f.h.output,node=>node.type===f.Logger),null);
  ready.props.onOverview();assert.deepEqual(f.routes,['home']);
  f.h.unmount();
});
test('ready court action requires a selected loaded player',async()=>{
  const {default:Home}=await loadComponent(new URL('shots/GametimeHome.jsx',base),{
    './CourtTrackerView':{ReadyCourt:()=>null},'@/components/ui/Icons':Empty
  });
  let launches=0,selects=0;
  const props={onStart:()=>launches++,onSelectPlayer:()=>selects++,onOverview:()=>{}};
  const button=tree=>findElement(tree,node=>node.type==='button'&&node.props.className==='gametime-start');
  button(Home({...props,playerId:null,player:null})).props.onClick();
  assert.equal(launches,0);assert.equal(selects,1);
  button(Home({...props,playerId:'child-one',player:{name:'Fixture'}})).props.onClick();
  assert.equal(launches,1);
});
