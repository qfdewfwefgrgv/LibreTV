import type { Metadata } from 'next';
import { Header } from '@/components/header';
import { SiteFooter } from '@/components/site-footer';
import { AIModelsLibrary } from '@/components/ai-models';

export const metadata: Metadata = {
  title: 'AI 模型库 · 25 家大模型官网直连 · 学生免费额度',
  description:
    '收录 DeepSeek、Kimi、豆包、通义千问、文心一言、智谱 GLM、GPT、Claude、Gemini、Grok、Muse、可灵等 25 家主流大模型的官方网页版入口，并整理学生认证可领取的免费额度。',
};

export default function AiPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 w-full mx-auto px-4 py-6">
        <AIModelsLibrary />
      </main>
      <SiteFooter />
    </div>
  );
}
