import type { Metadata } from 'next';
import MapClient from './map-client';

export const metadata: Metadata = {
  title: '世界地球仪 · 3D 卫星地图 · LibreTV',
  description: '可旋转的 3D 卫星地球仪，查看世界各国的卫星影像与地名，支持一键飞往各国。',
};

export default function MapPage() {
  return <MapClient />;
}
