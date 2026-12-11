"use client";
import { ReadyCourt } from './CourtTrackerView';
import Icon from '@/components/ui/Icons';

export default function GametimeHome({ player, playerId, onStart, onSelectPlayer, onOverview }) {
  const ready = Boolean(playerId && player);
  return <section className="gametime-home" aria-label="Gametime stat tracking">
    <div className="gametime-home-heading">
      <div><h1>Track the game</h1><p>{ready ? 'Recording for '+player.name : 'Choose your player to get started.'}</p></div>
      <span className="gametime-ready-label">Ready court</span>
    </div>
    <button className="gametime-start" type="button" onClick={ready ? onStart : onSelectPlayer}>
      <Icon name="basketball" size={24}/><span>{ready ? 'Start / resume game' : 'Choose player'}</span><span aria-hidden="true">→</span>
    </button>
    <div className="gametime-ready-court" aria-label="Basketball shot chart preview">
      <ReadyCourt />
    </div>
    <p className="gametime-home-note">Start or resume to record live shots, free throws and box-score stats. No game is created just by opening CourtIQ.</p>
    <button className="gametime-overview" type="button" onClick={onOverview}>View player dashboard <span aria-hidden="true">→</span></button>
  </section>;
}
