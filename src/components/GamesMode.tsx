import React, { useState } from 'react';
import { Layers, Sparkles, Swords, Users } from 'lucide-react';
import { MemoryGame } from './MemoryGame';
import { BalloonGame } from './BalloonGame';
import { TeamBattleMode } from './TeamBattleMode';
import { DuelMode } from './DuelMode';
import { sound } from '../utils/sound';

interface GamesModeProps {
  onEarnStars: (stars: number, reason: string) => void;
}

type GameSubTab = 'memory' | 'balloon' | 'team' | 'duel';

export const GamesMode: React.FC<GamesModeProps> = ({ onEarnStars }) => {
  const [tab, setTab] = useState<GameSubTab>('memory');

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 bg-white border-2 border-slate-200 rounded-2xl shadow-xs">
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setTab('memory');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              tab === 'memory'
                ? 'bg-sky-500 text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>Хосыг олох</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setTab('balloon');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              tab === 'balloon'
                ? 'bg-rose-500 text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>Бөмбөлөг хагалах</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setTab('team');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              tab === 'team'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Багийн тэмцээн</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setTab('duel');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-display font-extrabold text-xs sm:text-sm cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              tab === 'duel'
                ? 'bg-amber-500 text-slate-950 shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Swords className="w-4 h-4 shrink-0" />
            <span>2 хүний уралдаан</span>
          </button>
        </div>
      </div>

      {tab === 'memory' && <MemoryGame onEarnStars={onEarnStars} />}
      {tab === 'balloon' && <BalloonGame onEarnStars={onEarnStars} />}
      {tab === 'team' && <TeamBattleMode />}
      {tab === 'duel' && <DuelMode />}
    </div>
  );
};
