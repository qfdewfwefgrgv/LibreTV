import type { Metadata } from 'next';
import GameClient from './game-client';

export const metadata: Metadata = {
  title: '游戏盒 · 页游门户 · LibreTV',
  description: 'LibreTV 游戏盒。游玩《沧澜风云志》的五章武侠主线，探索回合制战斗与门派养成。',
};

export default function GamePage() {
  return <GameClient />;
}
