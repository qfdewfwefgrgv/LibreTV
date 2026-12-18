/**
 * 壁纸偏好：存在本机 localStorage，切换即时生效（写 html 上的 data-* 与 CSS 变量）。
 * 用模块级单例 + 订阅，保证头部下拉、背景层、其它组件看到的是同一份状态。
 */
export type WallpaperKind = 'none' | 'animated' | 'image' | 'color' | 'custom';
export interface WallpaperPreset {
  id: string;
  label: string;
  group: '动态' | '日漫' | '国漫' | '漫威' | '美女' | '风景' | '现实景观' | '纯色' | '自定义';
  kind: WallpaperKind;
  /** image/custom: 图片地址（custom 可存 dataURL）；color: CSS 颜色；animated: 动画名 */
  value: string;
}
const STORAGE_KEY = 'libretv:wallpaper:v2';
/** 旧版 key：只迁移用户明确选过的壁纸；旧版自动写入的 none 忽略，让新默认壁纸生效 */
const LEGACY_STORAGE_KEY = 'libretv:wallpaper';
export const NO_WALLPAPER: WallpaperPreset = {
  id: 'none',
  label: '不设壁纸（冷色调背景）',
  group: '动态',
  kind: 'none',
  value: '',
};
/** 默认壁纸：用户首次打开网址显示波雅·汉库克（同时保留日漫分类里的汉库克） */
export const DEFAULT_WALLPAPER: WallpaperPreset = {
  id: 'img-hancock',
  label: '波雅·汉库克 · 海暮',
  group: '日漫',
  kind: 'image',
  value: '/wallpapers/anime-hancock.jpg',
};
export const WALLPAPERS: WallpaperPreset[] = [
  NO_WALLPAPER,
  DEFAULT_WALLPAPER,
  { id: 'aurora', label: '极光流转', group: '动态', kind: 'animated', value: 'aurora' },
  { id: 'stars', label: '星河漂移', group: '动态', kind: 'animated', value: 'stars' },
  { id: 'breath', label: '呼吸渐变', group: '动态', kind: 'animated', value: 'breath' },
  { id: 'img-cold-night', label: '星海极光', group: '动态', kind: 'image', value: '/wallpapers/wp-default.jpg' },

  { id: 'img-hinata', label: '日向雏田 · 月华回眸（博人传）', group: '日漫', kind: 'image', value: '/wallpapers/anime-hinata.jpg' },
  { id: 'img-mei', label: '照美冥 · 雾隐水龙', group: '日漫', kind: 'image', value: '/wallpapers/anime-mei.jpg' },
  { id: 'img-sasuke', label: '宇智波佐助 · 雷夜', group: '日漫', kind: 'image', value: '/wallpapers/anime-sasuke.jpg' },
  { id: 'img-itachi', label: '宇智波鼬 · 血月鸦群', group: '日漫', kind: 'image', value: '/wallpapers/anime-itachi.jpg' },
  { id: 'img-uryu', label: '石田雨龙 · 灵子银弓', group: '日漫', kind: 'image', value: '/wallpapers/anime-uryu.jpg' },
  { id: 'img-byakuya', label: '朽木白哉 · 千本樱', group: '日漫', kind: 'image', value: '/wallpapers/anime-byakuya.jpg' },
  { id: 'img-sesshomaru', label: '杀生丸 · 满月妖华', group: '日漫', kind: 'image', value: '/wallpapers/anime-sesshomaru.jpg' },
  { id: 'img-kakashi', label: '旗木卡卡西 · 雷雨夜', group: '日漫', kind: 'image', value: '/wallpapers/anime-kakashi.jpg' },
  { id: 'img-nami', label: '娜美 · 碧海千阳', group: '日漫', kind: 'image', value: '/wallpapers/anime-nami.jpg' },
  { id: 'img-robin', label: '妮可·罗宾 · 遗迹碧海', group: '日漫', kind: 'image', value: '/wallpapers/anime-robin.jpg' },
  { id: 'img-yamato', label: '大和 · 雪月鬼角', group: '日漫', kind: 'image', value: '/wallpapers/anime-yamato.jpg' },
  { id: 'img-shirahoshi', label: '白星 · 深海龙宫', group: '日漫', kind: 'image', value: '/wallpapers/anime-shirahoshi.jpg' },
  { id: 'img-sakura', label: '春野樱 · 樱花百豪（博人传）', group: '日漫', kind: 'image', value: '/wallpapers/anime-sakura.jpg' },
  { id: 'img-tsunade', label: '纲手 · 木叶夕照', group: '日漫', kind: 'image', value: '/wallpapers/anime-tsunade.jpg' },
  { id: 'img-ino', label: '山中井野 · 花街夕照（博人传）', group: '日漫', kind: 'image', value: '/wallpapers/anime-ino.jpg' },
  { id: 'img-kushina', label: '漩涡玖辛奈 · 枫原晚霞', group: '日漫', kind: 'image', value: '/wallpapers/anime-kushina.jpg' },
  { id: 'img-rukia', label: '朽木露琪亚 · 雪夜冰轮', group: '日漫', kind: 'image', value: '/wallpapers/anime-rukia.jpg' },
  { id: 'img-rangiku', label: '松本乱菊 · 静灵暮色', group: '日漫', kind: 'image', value: '/wallpapers/anime-rangiku.jpg' },
  { id: 'img-mikasa', label: '三笠·阿克曼 · 城墙黄昏', group: '日漫', kind: 'image', value: '/wallpapers/anime-mikasa.jpg' },
  { id: 'img-nezuko', label: '灶门祢豆子 · 紫藤月夜', group: '日漫', kind: 'image', value: '/wallpapers/anime-nezuko.jpg' },
  { id: 'img-shinobu', label: '蝴蝶忍 · 蝶舞庭月', group: '日漫', kind: 'image', value: '/wallpapers/anime-shinobu.jpg' },
  { id: 'img-mitsuri', label: '甘露寺蜜璃 · 樱林春色', group: '日漫', kind: 'image', value: '/wallpapers/anime-mitsuri.jpg' },
  { id: 'img-rem', label: '蕾姆 · 月下庄园', group: '日漫', kind: 'image', value: '/wallpapers/anime-rem.jpg' },
  { id: 'img-emilia', label: '爱蜜莉雅 · 精灵湖畔', group: '日漫', kind: 'image', value: '/wallpapers/anime-emilia.jpg' },
  { id: 'img-asuna', label: '亚丝娜 · 浮空草原', group: '日漫', kind: 'image', value: '/wallpapers/anime-asuna.jpg' },
  { id: 'img-misaka', label: '御坂美琴 · 超电磁夜', group: '日漫', kind: 'image', value: '/wallpapers/anime-misaka.jpg' },
  { id: 'img-haibara', label: '灰原哀 · 雨夜实验室', group: '日漫', kind: 'image', value: '/wallpapers/anime-haibara.jpg' },
  { id: 'img-asuka', label: '明日香 · 黄昏座舱', group: '日漫', kind: 'image', value: '/wallpapers/anime-asuka.jpg' },
  { id: 'img-kikyo', label: '桔梗 · 月夜神箭', group: '日漫', kind: 'image', value: '/wallpapers/anime-kikyo.jpg' },
  { id: 'img-esdeath', label: '艾斯德斯 · 冰原女帝', group: '日漫', kind: 'image', value: '/wallpapers/anime-esdeath.jpg' },
  { id: 'img-saber', label: '阿尔托莉雅 · 湖光圣剑', group: '日漫', kind: 'image', value: '/wallpapers/anime-saber.jpg' },
  { id: 'img-yor', label: '约尔·福杰 · 夜色天台', group: '日漫', kind: 'image', value: '/wallpapers/anime-yor.jpg' },
  { id: 'img-riman-1', label: '夏日海岸 · 日漫', group: '日漫', kind: 'image', value: '/wallpapers/riman-1.jpg' },

  { id: 'img-tangsan', label: '唐三 · 蓝银皇', group: '国漫', kind: 'image', value: '/wallpapers/cn-tangsan.jpg' },
  { id: 'img-medusa', label: '美杜莎女王 · 紫月', group: '国漫', kind: 'image', value: '/wallpapers/cn-medusa.jpg' },
  { id: 'img-cn-xiaowu', label: '小舞 · 星斗月影', group: '国漫', kind: 'image', value: '/wallpapers/cn-xiaowu.jpg' },
  { id: 'img-cn-ningrongrong', label: '宁荣荣 · 七宝琉璃', group: '国漫', kind: 'image', value: '/wallpapers/cn-ningrongrong.jpg' },
  { id: 'img-cn-yunyun', label: '云韵 · 云岚山巅', group: '国漫', kind: 'image', value: '/wallpapers/cn-yunyun.jpg' },
  { id: 'img-cn-yanlingji', label: '焰灵姬 · 流火夜舞', group: '国漫', kind: 'image', value: '/wallpapers/cn-yanlingji.jpg' },
  { id: 'img-cn-honghong', label: '涂山红红 · 狐妖月下', group: '国漫', kind: 'image', value: '/wallpapers/cn-honghong.jpg' },
  { id: 'img-cn-fengbaobao', label: '冯宝宝 · 街头刀客', group: '国漫', kind: 'image', value: '/wallpapers/cn-fengbaobao.jpg' },

  { id: 'img-ironman', label: '钢铁侠 · 夜空装甲', group: '漫威', kind: 'image', value: '/wallpapers/marvel-ironman.jpg' },
  { id: 'img-spiderman', label: '蜘蛛侠 · 城市摆荡', group: '漫威', kind: 'image', value: '/wallpapers/marvel-spiderman.jpg' },
  { id: 'img-thor', label: '雷神 · 雷电彩虹桥', group: '漫威', kind: 'image', value: '/wallpapers/marvel-thor.jpg' },
  { id: 'img-manwei-1', label: '夜色英雄 · 漫威', group: '漫威', kind: 'image', value: '/wallpapers/manwei-1.jpg' },
  { id: 'img-marvel-captain', label: '美国队长 · 盾守黎明', group: '漫威', kind: 'image', value: '/wallpapers/marvel-captain.jpg' },
  { id: 'img-marvel-strange', label: '奇异博士 · 镜像空间', group: '漫威', kind: 'image', value: '/wallpapers/marvel-strange.jpg' },
  { id: 'img-marvel-scarlet', label: '绯红女巫 · 混沌红雾', group: '漫威', kind: 'image', value: '/wallpapers/marvel-scarlet.jpg' },
  { id: 'img-marvel-blackpanther', label: '黑豹 · 瓦坎达夜巡', group: '漫威', kind: 'image', value: '/wallpapers/marvel-blackpanther.jpg' },

  { id: 'img-meinv-1', label: '微光侧影', group: '美女', kind: 'image', value: '/wallpapers/meinv-1.jpg' },
  { id: 'img-meinv-2', label: '午后窗边', group: '美女', kind: 'image', value: '/wallpapers/meinv-2.jpg' },
  { id: 'img-beauty-seaside', label: '海边晨风', group: '美女', kind: 'image', value: '/wallpapers/beauty-seaside.jpg' },
  { id: 'img-beauty-bookstore', label: '书店时光', group: '美女', kind: 'image', value: '/wallpapers/beauty-bookstore.jpg' },
  { id: 'img-beauty-rainynight', label: '雨夜霓虹', group: '美女', kind: 'image', value: '/wallpapers/beauty-rainynight.jpg' },
  { id: 'img-beauty-garden', label: '花园午后', group: '美女', kind: 'image', value: '/wallpapers/beauty-garden.jpg' },
  { id: 'img-beauty-snowpeak', label: '雪山之巅', group: '美女', kind: 'image', value: '/wallpapers/beauty-snowpeak.jpg' },
  { id: 'img-beauty-cafe', label: '咖啡馆黄昏', group: '美女', kind: 'image', value: '/wallpapers/beauty-cafe.jpg' },

  { id: 'img-fengjing-1', label: '日照金山', group: '风景', kind: 'image', value: '/wallpapers/fengjing-1.jpg' },
  { id: 'img-fengjing-2', label: '雾中灯塔', group: '风景', kind: 'image', value: '/wallpapers/fengjing-2.jpg' },
  { id: 'img-fengjing-3', label: '樱花小径', group: '风景', kind: 'image', value: '/wallpapers/fengjing-3.jpg' },
  { id: 'img-landscape-blackbeach', label: '冰岛黑沙滩极光', group: '风景', kind: 'image', value: '/wallpapers/landscape-blackbeach.jpg' },
  { id: 'img-landscape-cloudsea', label: '黄山云海日出', group: '风景', kind: 'image', value: '/wallpapers/landscape-cloudsea.jpg' },
  { id: 'img-landscape-fuji', label: '富士山樱花', group: '风景', kind: 'image', value: '/wallpapers/landscape-fuji.jpg' },
  { id: 'img-landscape-autumn', label: '秋日白桦林', group: '风景', kind: 'image', value: '/wallpapers/landscape-autumn.jpg' },
  { id: 'img-landscape-galaxy', label: '海岛银河夜', group: '风景', kind: 'image', value: '/wallpapers/landscape-galaxy.jpg' },

  { id: 'img-xianshi-1', label: '千本鸟居', group: '现实景观', kind: 'image', value: '/wallpapers/xianshi-1.jpg' },
  { id: 'img-xianshi-2', label: '山间晨雾', group: '现实景观', kind: 'image', value: '/wallpapers/xianshi-2.jpg' },
  { id: 'img-real-greatwall', label: '万里长城', group: '现实景观', kind: 'image', value: '/wallpapers/real-greatwall.jpg' },
  { id: 'img-real-guilin', label: '桂林漓江', group: '现实景观', kind: 'image', value: '/wallpapers/real-guilin.jpg' },
  { id: 'img-real-santorini', label: '圣托里尼', group: '现实景观', kind: 'image', value: '/wallpapers/real-santorini.jpg' },
  { id: 'img-real-zhangjiajie', label: '张家界峰林', group: '现实景观', kind: 'image', value: '/wallpapers/real-zhangjiajie.jpg' },
  { id: 'img-real-kyoto', label: '京都红叶', group: '现实景观', kind: 'image', value: '/wallpapers/real-kyoto.jpg' },
  { id: 'img-real-skogafoss', label: '冰岛斯科加瀑布', group: '现实景观', kind: 'image', value: '/wallpapers/real-skogafoss.jpg' },

  { id: 'color-ink', label: '墨黑', group: '纯色', kind: 'color', value: '#0f1216' },
  { id: 'color-navy', label: '深海蓝', group: '纯色', kind: 'color', value: '#122238' },
  { id: 'color-slate', label: '雾灰', group: '纯色', kind: 'color', value: '#2b3138' },
  { id: 'color-forest', label: '松林绿', group: '纯色', kind: 'color', value: '#15251d' },
  { id: 'color-wine', label: '酒红', group: '纯色', kind: 'color', value: '#2a1416' },
  { id: 'color-sand', label: '暖沙', group: '纯色', kind: 'color', value: '#c9b79c' },
  { id: 'color-cream', label: '奶白', group: '纯色', kind: 'color', value: '#e8e4dc' },
  { id: 'color-sky', label: '天青', group: '纯色', kind: 'color', value: '#8fb3c9' },
  { id: 'color-pink', label: '藕粉', group: '纯色', kind: 'color', value: '#d8a7b1' },
  { id: 'color-grape', label: '葡萄紫', group: '纯色', kind: 'color', value: '#2b2236' },
];
export const WALLPAPER_GROUPS: WallpaperPreset['group'][] = [
  '动态',
  '日漫',
  '国漫',
  '漫威',
  '美女',
  '风景',
  '现实景观',
  '纯色',
];
const listeners = new Set<() => void>();
let current: WallpaperPreset = DEFAULT_WALLPAPER;
let hydrated = false;
function isPresetShape(value: unknown): value is WallpaperPreset {
  if (!value || typeof value !== 'object') return false;
  const preset = value as Partial<WallpaperPreset>;
  return (
    typeof preset.id === 'string' &&
    typeof preset.label === 'string' &&
    typeof preset.group === 'string' &&
    (preset.kind === 'none' ||
      preset.kind === 'animated' ||
      preset.kind === 'image' ||
      preset.kind === 'color' ||
      preset.kind === 'custom') &&
    typeof preset.value === 'string'
  );
}
export function loadWallpaper(): WallpaperPreset {
  if (hydrated) return current;
  hydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (isPresetShape(parsed)) current = parsed;
    } else {
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as unknown;
        if (isPresetShape(parsed) && parsed.kind !== 'none' && parsed.id !== 'none') current = parsed;
      }
    }
    // 旧默认“星海极光”统一迁移到新默认“波雅·汉库克”，用户自己选过的壁纸保持不变
    if (current.id === 'default-cold-night') current = DEFAULT_WALLPAPER;
  } catch {
    // 隐私模式或存储被禁用时使用默认壁纸
  }
  if (!current) current = DEFAULT_WALLPAPER;
  return current;
}
/** 把偏好写到 html 上：背景层与纯色/动画样式都读这几个属性 */
export function applyWallpaper(preset: WallpaperPreset) {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.dataset.wp = preset.kind === 'none' ? 'off' : 'on';
  html.dataset.wpKind = preset.kind;
  html.dataset.wpAnim = preset.kind === 'animated' ? preset.value : '';
  html.style.setProperty('--wp-image', preset.kind === 'image' || preset.kind === 'custom' ? `url("${preset.value}")` : 'none');
  html.style.setProperty('--wp-color', preset.kind === 'color' ? preset.value : 'transparent');
}
export function setWallpaper(preset: WallpaperPreset) {
  current = preset;
  hydrated = true;
  applyWallpaper(preset);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preset));
  } catch {
    // 自定义大图可能超配额：本次会话仍生效
  }
  listeners.forEach((fn) => fn());
}
export function getWallpaper(): WallpaperPreset {
  return loadWallpaper();
}
export function subscribeWallpaper(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
/** 自定义上传：按屏幕需要压缩（PC 最长边 1920、手机 1600），避免 localStorage 超限和手机糊图 */
export function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxEdge = typeof window !== 'undefined' && window.innerWidth >= 1024 ? 1920 : 1600;
      const nw = img.naturalWidth || img.width || maxEdge;
      const nh = img.naturalHeight || img.height || maxEdge;
      const scale = Math.min(1, maxEdge / Math.max(nw, nh));
      const width = Math.max(1, Math.round(nw * scale));
      const height = Math.max(1, Math.round(nh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('浏览器不支持图片处理'));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // 透明 PNG 转 JPEG 时用冷色底，避免透明区域变黑/变白
      ctx.fillStyle = '#0a1220';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      let quality = 0.86;
      let data = canvas.toDataURL('image/jpeg', quality);
      // 极端复杂图片再降一档，确保 localStorage 能存下
      while (data.length > 3_200_000 && quality > 0.6) {
        quality -= 0.08;
        data = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(data);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败（HEIC 等格式请先转成 JPG/PNG）'));
    };
    img.src = url;
  });
}