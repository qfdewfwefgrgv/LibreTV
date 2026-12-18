import type { MetadataRoute } from 'next';

const BASE = 'https://dianying.online';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const routes: Array<[string, number, string]> = [
    ['/', 1, 'daily'],
    ['/space', 0.7, 'weekly'],
    ['/game', 0.6, 'weekly'],
    ['/ai', 0.6, 'weekly'],
    ['/comic', 0.6, 'weekly'],
    ['/short', 0.6, 'weekly'],
    ['/live', 0.6, 'weekly'],
    ['/music', 0.5, 'weekly'],
    ['/platform-live', 0.5, 'weekly'],
    ['/github', 0.4, 'weekly'],
    ['/about', 0.4, 'monthly'],
  ];
  return routes.map(([path, priority, changeFrequency]) => ({
    url: BASE + path,
    lastModified: now,
    changeFrequency: changeFrequency as 'daily' | 'weekly' | 'monthly',
    priority,
  }));
}