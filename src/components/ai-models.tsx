'use client';

/**
 * AI 模型库 —— 独立模块（/ai），与「游戏」「直播」平级的站点入口。
 * 分三组收录国内外主流大模型官网（国内直连 / 海外需代理 / 视频图像），
 * 下面单列一节「学生认证 · 免费额度」，写清哪些平台学生认证后能白嫖。
 * 数据口径：2026-12-16 整理，各家活动随时调整，以官网当期政策为准。
 */

interface AiSite {
  name: string;
  icon: string;
  tag: string;
  url: string;
  color: string;
  /** 是否需要代理才能稳定访问 */
  proxy?: boolean;
}

interface AiGroup {
  title: string;
  hint: string;
  sites: AiSite[];
}

const GROUPS: AiGroup[] = [
  {
    title: '国内直连 · 不用代理',
    hint: '打开就能用，注册即对话',
    sites: [
      { name: 'DeepSeek',   icon: '🐋', tag: '深度求索 · 推理/代码', url: 'https://chat.deepseek.com/',        color: '#4D6BFE' },
      { name: 'Kimi',       icon: '🌙', tag: '月之暗面 · 长文本',     url: 'https://www.kimi.com/',             color: '#7C3AED' },
      { name: '豆包',       icon: '🫘', tag: '字节 · 多模态',         url: 'https://www.doubao.com/chat/',      color: '#3B82F6' },
      { name: '通义千问',   icon: '☁️', tag: '阿里 · 办公/文档',      url: 'https://www.tongyi.com/',           color: '#615CED' },
      { name: '文心一言',   icon: '🧭', tag: '百度 · 中文创作',       url: 'https://yiyan.baidu.com/',          color: '#2932E1' },
      { name: '腾讯元宝',   icon: '💬', tag: '混元 + DeepSeek 双引擎', url: 'https://yuanbao.tencent.com/chat',  color: '#07C160' },
      { name: '智谱 GLM',   icon: '🔮', tag: '智谱 AI · 国产开源',    url: 'https://chatglm.cn/',               color: '#F59E0B' },
      { name: '讯飞星火',   icon: '✨', tag: '科大讯飞 · 语音强项',   url: 'https://xinghuo.xfyun.cn/desk',     color: '#2B7FFF' },
      { name: '海螺 AI',    icon: '🐚', tag: 'MiniMax · 长文/语音',   url: 'https://hailuoai.com/',             color: '#FF6B6B' },
      { name: '跃问',       icon: '🪜', tag: '阶跃星辰 · 多模态',     url: 'https://yuewen.cn/chats/new',       color: '#8B5CF6' },
      { name: '天工 AI',    icon: '🪶', tag: '昆仑万维 · 搜索增强',   url: 'https://www.tiangong.cn/',          color: '#0EA5E9' },
      { name: '硅基流动',   icon: '⚡', tag: 'SiliconFlow · 模型聚合', url: 'https://cloud.siliconflow.cn/',    color: '#22D3EE' },
    ],
  },
  {
    title: '海外模型 · 通常需要代理',
    hint: '国内网络直连一般打不开，需自备网络环境',
    sites: [
      { name: 'GPT-6.3',   icon: '🧠', tag: 'OpenAI · 通用/画图',  url: 'https://chatgpt.com/',            color: '#10A37F', proxy: true },
      { name: 'Claude',    icon: '📖', tag: 'Anthropic · 长文写作', url: 'https://claude.ai/new',          color: '#D97757', proxy: true },
      { name: 'Gemini',    icon: '💎', tag: 'Google · 多模态',      url: 'https://gemini.google.com/app',   color: '#4285F4', proxy: true },
      { name: 'Grok',      icon: '🚀', tag: 'xAI · 实时联网',       url: 'https://grok.com/',               color: '#111827', proxy: true },
      { name: 'Copilot',   icon: '🪟', tag: '微软 · 办公集成',      url: 'https://copilot.microsoft.com/',  color: '#2563EB', proxy: true },
      { name: 'Perplexity', icon: '🔍', tag: 'AI 搜索 · 带引用',    url: 'https://www.perplexity.ai/',      color: '#20B8CD', proxy: true },
      { name: 'Mistral',   icon: '🌬️', tag: '欧洲开源 · Le Chat',   url: 'https://chat.mistral.ai/chat',    color: '#FF7000', proxy: true },
    ],
  },
  {
    title: '视频 · 图像生成',
    hint: '文生视频 / 文生图，Muse 也在这一组',
    sites: [
      { name: 'Muse',      icon: '🎬', tag: 'Meta · 视频生成',  url: 'https://muse-video.ai/',                color: '#8B5CF6' },
      { name: '可灵 AI',   icon: '🎥', tag: '快手 · 视频生成',  url: 'https://klingai.kuaishou.com/',         color: '#F43F5E' },
      { name: '即梦 AI',   icon: '🖼️', tag: '字节 · 图/视频',   url: 'https://jimeng.jianying.com/',          color: '#EC4899' },
      { name: 'Sora',      icon: '🎞️', tag: 'OpenAI · 视频',    url: 'https://sora.com/',                     color: '#0EA5E9', proxy: true },
      { name: 'Midjourney', icon: '⛵', tag: 'AI 绘画 · 高质量', url: 'https://www.midjourney.com/',           color: '#6366F1', proxy: true },
      { name: 'Runway',    icon: '🎬', tag: '视频编辑 · Gen 系列', url: 'https://runwayml.com/',               color: '#22C55E', proxy: true },
    ],
  },
];

interface StudentPerk {
  name: string;
  icon: string;
  url: string;
  perk: string;
  /** 认证方式 */
  how: string;
  level: '高' | '中' | '低';
}

/** 学生认证类免费额度：整理自各家公开活动，随时可能调整 */
const STUDENT_PERKS: StudentPerk[] = [
  {
    name: 'GitHub Copilot',
    icon: '🐙',
    url: 'https://education.github.com/pack',
    perk: 'Copilot Pro 完全免费（不限量补全 + 聊天）',
    how: 'GitHub 学生开发者包，用学信网/校园邮箱验证',
    level: '高',
  },
  {
    name: '智谱 BigModel',
    icon: '🔮',
    url: 'https://bigmodel.cn/',
    perk: '学生认证后赠送体验额度（GLM 系列全模型可用）',
    how: '开放平台实名 + 学生认证，额度到账即可调 API',
    level: '高',
  },
  {
    name: '硅基流动 SiliconFlow',
    icon: '⚡',
    url: 'https://cloud.siliconflow.cn/',
    perk: '新用户送额度，学生认证另有加赠',
    how: '注册后实名，学生身份在控制台提交认证',
    level: '中',
  },
  {
    name: '阿里云百炼 / 通义',
    icon: '☁️',
    url: 'https://bailian.console.aliyun.com/',
    perk: '高校学生认证可领免费额度，新用户各模型有免费 token',
    how: '阿里云高校计划 + 百炼开通，按模型领取',
    level: '中',
  },
  {
    name: '百度千帆 / 文心',
    icon: '🧭',
    url: 'https://qianfan.cloud.baidu.com/',
    perk: '学生认证赠 ERNIE 系列免费额度',
    how: '百度智能云实名 + 学生认证',
    level: '中',
  },
  {
    name: '讯飞星火开放平台',
    icon: '✨',
    url: 'https://xinghuo.xfyun.cn/sparkapi',
    perk: '新用户送 tokens，校园活动期有额外赠送',
    how: '注册实名，活动期在控制台领取',
    level: '中',
  },
  {
    name: 'Google Gemini',
    icon: '💎',
    url: 'https://gemini.google.com/',
    perk: '部分地区学生可领 AI Pro 免费试用（需 .edu 邮箱）',
    how: '地区限制严格，需对应国家校园邮箱 + 代理',
    level: '低',
  },
  {
    name: 'Perplexity',
    icon: '🔍',
    url: 'https://www.perplexity.ai/',
    perk: '曾开放学生免费 Pro 活动，按学期发放',
    how: '学生邮箱验证，活动是否开放看官网当期',
    level: '低',
  },
  {
    name: 'DeepSeek 开放平台',
    icon: '🐋',
    url: 'https://platform.deepseek.com/',
    perk: '暂无学生计划，按量付费（网页版免费不限量）',
    how: '网页版 chat.deepseek.com 直接免费用，不用认证',
    level: '低',
  },
];

const LEVEL_STYLE: Record<StudentPerk['level'], { text: string; cls: string }> = {
  高: { text: '稳定可领', cls: 'bg-success/15 text-success' },
  中: { text: '活动期可领', cls: 'bg-warning/15 text-warning' },
  低: { text: '看当期政策', cls: 'bg-line text-muted' },
};

function SiteCard({ s }: { s: AiSite }) {
  return (
    <a
      href={s.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group relative overflow-hidden rounded-xl border border-line bg-surface p-3 transition hover:-translate-y-0.5 hover:border-accent/50"
    >
      <span
        className="absolute inset-x-0 top-0 h-0.5 opacity-70"
        style={{ background: `linear-gradient(90deg, ${s.color}, transparent)` }}
      />
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-base" style={{ background: `${s.color}22` }}>
          {s.icon}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-content sm:text-sm">{s.name}</p>
          <p className="truncate text-[10px] text-faint">{s.tag}</p>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="truncate text-[10px] text-accent opacity-0 transition group-hover:opacity-100">打开官网 ↗</span>
        {s.proxy && <span className="shrink-0 rounded bg-line/70 px-1 py-0.5 text-[9px] text-muted">需代理</span>}
      </div>
    </a>
  );
}

export function AIModelsLibrary() {
  const total = GROUPS.reduce((n, g) => n + g.sites.length, 0);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <header className="rounded-2xl border border-line bg-surface-raised p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-content sm:text-2xl">AI 模型库</h1>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted sm:text-sm">
              收录 {total} 家主流大模型的官方网页版入口，按国内直连 / 海外需代理 / 视频图像分三组。
              点卡片在新标签打开，不用装客户端、不用配 Key。
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-accent/12 px-2.5 py-1 text-[10px] font-semibold text-accent">{total} 家</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-muted">
          <span className="rounded-full border border-line px-2 py-0.5">对话 / 推理 / 写作</span>
          <span className="rounded-full border border-line px-2 py-0.5">搜索 / 联网</span>
          <span className="rounded-full border border-line px-2 py-0.5">视频 / 图像生成</span>
          <span className="rounded-full border border-line px-2 py-0.5">学生认证免费额度</span>
        </div>
      </header>

      {GROUPS.map((group) => (
        <section key={group.title} className="rounded-2xl border border-line bg-surface-raised p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline gap-2">
            <span className="h-3.5 w-1 rounded-full bg-accent" />
            <h2 className="text-sm font-bold text-content sm:text-base">{group.title}</h2>
            <span className="text-[11px] text-faint">{group.hint}</span>
            <span className="ml-auto text-[10px] text-faint">{group.sites.length} 家</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {group.sites.map((s) => (
              <SiteCard key={s.name} s={s} />
            ))}
          </div>
        </section>
      ))}

      <section className="rounded-2xl border border-line bg-surface-raised p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-content sm:text-base">🎓 学生认证 · 免费额度</h2>
          <span className="rounded-full bg-line/70 px-1.5 py-0.5 text-[9px] text-muted">2026-12 整理</span>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted sm:text-xs">
          下面这些平台用学生身份认证后能白嫖额度。标「稳定可领」的基本一直在开，「看当期政策」的过一段时间可能就没了，点进去以官网为准。
        </p>

        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {STUDENT_PERKS.map((p) => {
            const lv = LEVEL_STYLE[p.level];
            return (
              <li key={p.name}>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-full items-start gap-2.5 rounded-lg border border-line/70 bg-surface p-2.5 transition hover:border-accent/50"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-line/50 text-sm">{p.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-content">{p.name}</span>
                      <span className={`rounded px-1 py-0.5 text-[9px] font-semibold ${lv.cls}`}>{lv.text}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{p.perk}</p>
                    <p className="mt-0.5 text-[10px] text-faint">认证：{p.how}</p>
                  </div>
                </a>
              </li>
            );
          })}
        </ul>

        <p className="mt-3 text-[10px] leading-relaxed text-faint">
          注意：学生认证一般要实名 + 校园邮箱/学信网，一个身份只能领一次；代领、倒卖额度会被封号。各家条款以官网为准，本页只做索引。
        </p>
      </section>
    </div>
  );
}
