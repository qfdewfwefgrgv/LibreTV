import type { Metadata } from 'next';
import GameClient from './game-client';

export const metadata: Metadata = {
  title: '游戏盒 · 页游门户 · LibreTV',
  description: 'LibreTV 游戏盒。游玩《沧澜风云志》的六章武侠主线，探索照夜渡委托与回合制战斗。',
};

export default function GamePage() {
  return <GameClient />;
}
