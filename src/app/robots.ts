import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/admin', '/watch'],
    },
    sitemap: 'https://dianying.online/sitemap.xml',
    host: 'https://dianying.online',
  };
}