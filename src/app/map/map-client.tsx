'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Header } from '@/components/header';
import PanoViewer, { type PanoLink } from './pano-viewer';
import { COUNTRIES } from './countries';
import { recordMemory } from '@/lib/user-memory';

type StreetViewPoint = { id: string; lat: number; lng: number; dist: number; bearing: number; date: string };
type PanoInfo = {
  id: string;
  lat: number;
  lng: number;
  heading: number;
  date: string;
  address: string;
  links: PanoLink[];
};
type CoveragePoint = { id: string; lat: number; lng: number };
type StreetViewData = {
  ok: boolean;
  blocked?: string;
  empty?: boolean;
  message?: string;
  center?: { lat: number; lng: number };
  nearest?: PanoInfo;
  points?: StreetViewPoint[];
};

/** 全局 Cesium（由 public/cesium/Cesium.js 的 UMD 构建挂载到 window） */
type BMapApi = any;

declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
    BMap?: BMapApi;
    __libretvBaiduReady?: () => void;
    Cesium?: {
      Viewer: new (el: HTMLElement, options: Record<string, unknown>) => CesiumViewer;
      UrlTemplateImageryProvider: new (options: Record<string, unknown>) => UrlTemplateProvider;
      WebMercatorTilingScheme: new () => unknown;
      Cartesian2: new (x: number, y: number) => unknown;
      Cartesian3: {
        fromDegrees: (lon: number, lat: number, h?: number) => unknown;
        fromRadians: (lon: number, lat: number, h?: number) => unknown;
        UNIT_Z: unknown;
      };
      Color: { fromCssColorString: (css: string) => unknown };
      Cartographic: {
        fromCartesian: (cartesian: unknown) => { longitude: number; latitude: number; height: number } | undefined;
        fromRadians: (lon: number, lat: number, h?: number) => unknown;
        fromDegrees: (lon: number, lat: number, h?: number) => unknown;
      };
      ScreenSpaceEventHandler: new (canvas: HTMLCanvasElement) => ScreenSpaceEventHandler;
      ScreenSpaceEventType: {
        LEFT_CLICK: number;
        LEFT_DOWN: number;
        MOUSE_MOVE: number;
        LEFT_UP: number;
      };
      Ion: { defaultAccessToken: string };
      Cesium3DTileset: {
        fromIonAssetId: (id: number, options?: Record<string, unknown>) => Promise<Cesium3DTileset>;
      };
      createGooglePhotorealistic3DTileset: (options?: Record<string, unknown>) => Promise<Cesium3DTileset>;
      Cesium3DTileStyle: new (style: Record<string, unknown>) => unknown;
    };
  }
}

type Cesium3DTileset = {
  style: unknown;
  maximumScreenSpaceError: number;
};

type ScreenMovement = {
  position?: { x: number; y: number };
  startPosition?: { x: number; y: number };
  endPosition?: { x: number; y: number };
};

type ScreenSpaceEventHandler = {
  setInputAction: (action: (movement: ScreenMovement) => void, type: number) => void;
  destroy: () => void;
};

type UrlTemplateProvider = {
  requestImage: (x: number, y: number, level: number, request?: unknown) => Promise<unknown>;
};

type ImageryLayer = { maximumLevel: number; alpha: number; brightness: number };

type CesiumViewer = {
  camera: {
    setView: (o: Record<string, unknown>) => void;
    flyTo: (o: Record<string, unknown>) => void;
    rotate: (axis: unknown, angle: number) => void;
    rotateLeft: (angle?: number) => void;
    rotateRight: (angle?: number) => void;
    rotateUp: (angle?: number) => void;
    rotateDown: (angle?: number) => void;
    zoomIn: (amount?: number) => void;
    zoomOut: (amount?: number) => void;
    pickEllipsoid: (windowPos: { x: number; y: number }) => unknown | undefined;
    getPickRay: (windowPos: { x: number; y: number }) => unknown | undefined;
    positionCartographic: { longitude: number; latitude: number; height: number };
    heading: number;
    pitch: number;
    frustum: { near: number };
    moveEnd: { addEventListener: (fn: () => void) => () => void };
  };
  entities: {
    add: (options: Record<string, unknown>) => unknown;
    remove: (entity: unknown) => void;
    removeAll: () => void;
  };
  imageryLayers: {
    removeAll: () => void;
    addImageryProvider: (p: unknown) => ImageryLayer;
    get: (index: number) => ImageryLayer | undefined;
    length: number;
  };
  scene: {
    canvas: HTMLCanvasElement;
    globe: {
      baseColor: unknown;
      maximumScreenSpaceError: number;
      depthTestAgainstTerrain: boolean;
      show: boolean;
      showGroundAtmosphere: boolean;
      pick: (ray: unknown, scene: unknown) => unknown | undefined;
    };
    screenSpaceCameraController: { minimumZoomDistance: number; enableRotate: boolean };
    fog: { enabled: boolean; density: number };
    skyAtmosphere: { show: boolean };
    pickPositionSupported: boolean;
    pickPosition: (windowPos: unknown) => unknown | undefined;
    sampleHeight?: (carto: unknown) => number | undefined;
    sampleHeightMostDetailed?: (cartographics: unknown[]) => Promise<Array<{ height: number }>>;
    primitives: { add: (p: unknown) => unknown; remove: (p: unknown) => boolean };
  };
  destroy: () => void;
  isDestroyed: () => boolean;
};

/** 天地图 tk 只放服务端环境变量，前端不保存、不传输任何密钥 */
const ION_STORAGE = 'libretv:cesium-ion-token';
const BAIDU_AK_STORAGE = 'libretv:baidu-ak';
const APPLY_URL = 'https://cloudcenter.tianditu.gov.cn/center/development/myApp';
const ION_APPLY_URL = 'https://ion.cesium.com/signup';
const BAIDU_APPLY_URL = 'https://lbs.baidu.com/apiconsole';
const OSM_BUILDINGS_ASSET_ID = 96188; // Cesium ion 官方 OSM Buildings 全球建筑图层
const GOOGLE_3D_ASSET_ID = 2275207; // Cesium ion 内的 Google Photorealistic 3D Tiles（真实贴图房屋）
const CESIUM_SCRIPT = '/cesium/Cesium.js';

/** 第一人称：人眼高度（米）与近水平俯角（弧度），不再是俯视地图 */
const GROUND_EYE_HEIGHT = 1.7;
const GROUND_PITCH = -0.035;
/** 2D 影像兜底高度：纯影像贴地会被拉伸，只能抬高斜视 */
const FLAT_EYE_HEIGHT = 80;
const FLAT_PITCH = -0.32;

/** 三维探索预设：境外用 Google 实景 3D；国内无该覆盖，用 OSM 3D 建筑白模 */
type ExploreSpot = { n: string; lon: number; lat: number; cn?: boolean };
const THREED_SPOTS: ExploreSpot[] = [
  { n: '东京 · 银座', lon: 139.7671, lat: 35.6812 },
  { n: '纽约 · 曼哈顿', lon: -73.9857, lat: 40.7484 },
  { n: '巴黎 · 铁塔', lon: 2.2945, lat: 48.8584 },
  { n: '伦敦 · 泰晤士', lon: -0.1276, lat: 51.5072 },
  { n: '悉尼 · 歌剧院', lon: 151.2153, lat: -33.8568 },
  { n: '旧金山 · 金门', lon: -122.4783, lat: 37.8199 },
  { n: '罗马 · 斗兽场', lon: 12.4922, lat: 41.8902 },
  { n: '北京 · 国贸', lon: 116.4615, lat: 39.9087, cn: true },
  { n: '上海 · 陆家嘴', lon: 121.5057, lat: 31.2397, cn: true },
  { n: '深圳 · 福田', lon: 114.0579, lat: 22.5431, cn: true },
];

/**
 * 第一人称地面模式：弱化 2D 底图、开启雾效与大气，
 * 让 3D 建筑/实景网格产生近大远小的立体感，而不是「一张被放大的地图」。
 */
function applyGroundStyle(Cesium: NonNullable<Window['Cesium']>, viewer: CesiumViewer, has3D: boolean) {
  if (!has3D) return;
  for (let i = 0; i < viewer.imageryLayers.length; i++) {
    const l = viewer.imageryLayers.get(i);
    if (!l) continue;
    l.alpha = 0.35;
    l.brightness = 0.75;
  }
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#2b3640');
  viewer.scene.fog.enabled = true;
  viewer.scene.fog.density = 0.00018;
  viewer.scene.skyAtmosphere.show = true;
  viewer.scene.globe.showGroundAtmosphere = true;
}

/** 退出地面模式，恢复底图默认观感 */
function restoreGroundStyle(Cesium: NonNullable<Window['Cesium']>, viewer: CesiumViewer) {
  for (let i = 0; i < viewer.imageryLayers.length; i++) {
    const l = viewer.imageryLayers.get(i);
    if (!l) continue;
    l.alpha = 1;
    l.brightness = 1;
  }
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b3a5e');
  viewer.scene.fog.enabled = true;
  viewer.scene.fog.density = 0.0002;
}

type LayerMode = 'satellite' | 'vector' | 'recent' | 'google';

/** 底部快捷国家（从完整库里挑常用的） */
const QUICK_NAMES = ['中国', '美国', '俄罗斯', '日本', '韩国', '印度', '德国', '法国', '英国', '巴西', '澳大利亚', '加拿大', '埃及', '南非'];
const QUICK_COUNTRIES = QUICK_NAMES.map((n) => COUNTRIES.find((c) => c.n === n)).filter((c): c is (typeof COUNTRIES)[number] => !!c);

/** 动态加载 Cesium UMD（带引用计数，避免重复插入 script） */
let cesiumPromise: Promise<NonNullable<Window['Cesium']>> | null = null;
function loadCesium(): Promise<NonNullable<Window['Cesium']>> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  if (cesiumPromise) return cesiumPromise;
  cesiumPromise = new Promise((resolve, reject) => {
    window.CESIUM_BASE_URL = '/cesium/';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/cesium/Widgets/widgets.css';
    document.head.appendChild(link);
    const script = document.createElement('script');
    script.src = CESIUM_SCRIPT;
    script.async = true;
    script.onload = () => (window.Cesium ? resolve(window.Cesium) : reject(new Error('Cesium 未挂载到 window')));
    script.onerror = () => reject(new Error('Cesium 脚本加载失败'));
    document.head.appendChild(script);
  });
  return cesiumPromise;
}

/** WGS84 → BD09（百度全景要求 BD09 坐标） */
function wgs84ToBd09(lng: number, lat: number) {
  const pi = Math.PI;
  const xPi = pi * 3000.0 / 180.0;
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  const transformLat = (x: number, y: number) => {
    let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * pi) + 20.0 * Math.sin(2.0 * x * pi)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(y * pi) + 40.0 * Math.sin(y / 3.0 * pi)) * 2.0 / 3.0;
    ret += (160.0 * Math.sin(y / 12.0 * pi) + 320.0 * Math.sin(y * pi / 30.0)) * 2.0 / 3.0;
    return ret;
  };
  const transformLng = (x: number, y: number) => {
    let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * pi) + 20.0 * Math.sin(2.0 * x * pi)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(x * pi) + 40.0 * Math.sin(x / 3.0 * pi)) * 2.0 / 3.0;
    ret += (150.0 * Math.sin(x / 12.0 * pi) + 300.0 * Math.sin(x / 30.0 * pi)) * 2.0 / 3.0;
    return ret;
  };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = lat / 180.0 * pi;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * pi);
  dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * pi);
  const mgLat = lat + dLat;
  const mgLng = lng + dLng;
  const bdLat = mgLat + 0.00002 * Math.sin(mgLng * xPi);
  const bdLng = mgLng + 0.000003 * Math.cos(mgLat * xPi);
  return { lng: bdLng + 0.0065, lat: bdLat + 0.006 };
}

/** 动态加载百度 JSAPI 4.0（按需，不随首屏加载，不在代码里内置 key） */
let baiduPromise: Promise<BMapApi> | null = null;
let baiduLoadedAk = '';
function loadBaidu(ak: string): Promise<BMapApi> {
  if (window.BMap && baiduLoadedAk === ak) return Promise.resolve(window.BMap);
  if (baiduPromise && baiduLoadedAk === ak) return baiduPromise;
  // 更换 AK 时清除旧脚本与旧实例，避免错误 AK 永久锁死百度全景
  if (baiduLoadedAk && baiduLoadedAk !== ak) {
    document.querySelectorAll('script[data-libretv-baidu]').forEach((el) => el.remove());
    try {
      delete window.BMap;
    } catch {
      window.BMap = undefined;
    }
    baiduPromise = null;
  }
  baiduLoadedAk = ak;
  baiduPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      baiduPromise = null;
      reject(new Error('百度地图脚本加载超时，请检查 AK 或网络'));
    }, 12_000);
    const cbName = '__libretvBaiduReady';
    window[cbName] = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!window.BMap) {
        baiduPromise = null;
        reject(new Error('百度地图脚本已加载但未初始化'));
        return;
      }
      resolve(window.BMap);
    };
    const script = document.createElement('script');
    script.dataset.libretvBaidu = '1';
    script.src = `https://api.map.baidu.com/api?v=4.0&ak=${encodeURIComponent(ak)}&callback=${cbName}`;
    script.async = true;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      baiduPromise = null;
      reject(new Error('百度地图脚本加载失败'));
    };
    document.head.appendChild(script);
  });
  return baiduPromise;
}

/** 把瓦片 Blob 转成 Cesium 可用的图片对象 */
async function blobToImage(blob: Blob): Promise<unknown> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('瓦片解码失败'));
    img.src = URL.createObjectURL(blob);
  });
}

/** 天地图瓦片统一走本站服务端代理，浏览器侧不出现 tk */
const tileTemplate = (layer: string) => `/api/map/tile?layer=${layer}&z={z}&x={x}&y={y}`;
const tileUrl = (layer: string, x: number, y: number, z: number) =>
  `/api/map/tile?layer=${layer}&z=${z}&x=${x}&y=${y}`;

/**
 * 天地图 WMTS 影像（球面墨卡托 / EPSG:3857），经 /api/map/tile 代理。
 * 底图启用「高清优先」：17/18 级先请求真实瓦片；服务端已把“此级别下无影像”
 * 提示图换成透明瓦片，客户端识别后自动回退到 16 级父瓦片，兼顾清晰度与无提示图。
 */
function tiandituProvider(
  Cesium: NonNullable<Window['Cesium']>,
  layer: string,
  detectWarning: boolean,
): UrlTemplateProvider {
  const provider = new Cesium.UrlTemplateImageryProvider({
    url: tileTemplate(layer),
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    maximumLevel: 18,
    credit: '© 天地图',
  });

  if (!detectWarning) return provider;

  const original = provider.requestImage.bind(provider);
  provider.requestImage = async (x, y, level, request) => {
    if (level <= 16) return original(x, y, level, request);

    const fallback = () => {
      const shift = level - 16;
      return original(x >> shift, y >> shift, 16, request);
    };
    try {
      const res = await fetch(tileUrl(layer, x, y, level));
      if (!res.ok) return fallback();
      const blob = await res.blob();
      // 服务端已把“无影像”提示图换成 70 字节透明瓦片；命中就回退到 16 级父瓦片
      if (blob.size < 2_000) return fallback();
      return await blobToImage(blob);
    } catch {
      return fallback();
    }
  };
  return provider;
}

/**
 * 近期卫星底图：服务端按瓦片位置选择 EOX Sentinel-2 cloudless 年度镶嵌（境外 10m）
 * 或天地图（中国及周边），前端只请求统一地址，保证 Cesium 原生加载与缓存行为。
 */
function recentSatelliteProvider(
  Cesium: NonNullable<Window['Cesium']>,
  year: string,
): UrlTemplateProvider {
  return new Cesium.UrlTemplateImageryProvider({
    url: `/api/map/recent-tile?year=${year}&z={z}&x={x}&y={y}`,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    maximumLevel: 18,
    credit: 'Sentinel-2 cloudless © EOX / Copernicus · © 天地图',
  });
}

/**
 * Google Maps 高清影像：与 google.com/maps 同源瓦片，最高 20 级（房屋/村庄清晰）。
 * 全部经本站 /api/map/google-tile 代理；中国及周边瓦片服务端自动切天地图合规底图。
 */
function googleHdProvider(
  Cesium: NonNullable<Window['Cesium']>,
  style: 's' | 'y' | 'm',
): UrlTemplateProvider {
  return new Cesium.UrlTemplateImageryProvider({
    url: `/api/map/google-tile?style=${style}&z={z}&x={x}&y={y}`,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    maximumLevel: 20,
    credit: '© Google Maps · 中国及周边 © 天地图',
  });
}

/** Google 高清底图可用到 20 级；天地图底图 18 级（含智能回退），注记限制 16 级以避免提示图 */
function applyMaxLevel(viewer: CesiumViewer, maxBase = 18) {
  const base = viewer.imageryLayers.get(0);
  const label = viewer.imageryLayers.get(1);
  if (base) base.maximumLevel = maxBase;
  if (label) label.maximumLevel = 16;
}

/** 中国及周边的保守外包框（与服务端一致）；该区域走天地图合规底图 */
function inChinaBox(lon: number, lat: number) {
  return lon >= 73 && lon <= 135 && lat >= 3 && lat <= 54;
}

export default function MapClient() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CesiumViewer | null>(null);
  const rotateRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<number | null>(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [proxyConfigured, setProxyConfigured] = useState<boolean | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [layer, setLayer] = useState<LayerMode>('google');
  const layerRef = useRef<LayerMode>('google');
  const [googleStyle, setGoogleStyle] = useState<'s' | 'y' | 'm'>('y');
  const googleStyleRef = useRef<'s' | 'y' | 'm'>('y');
  const [gmapsUrl, setGmapsUrl] = useState('');
  const gmapsOpenRef = useRef(false);
  const [aroundOpen, setAroundOpen] = useState(false);
  const [aroundLoading, setAroundLoading] = useState(false);
  const [aroundData, setAroundData] = useState<StreetViewData | null>(null);
  const [aroundPano, setAroundPano] = useState<{ id: string; yaw: number; seq?: number } | null>(null);
  // 街景覆盖（Google Maps 蓝线）与「点一下走进高清街景」
  const [svMode, setSvMode] = useState(false);
  const svModeRef = useRef(false);
  const [svCoverage, setSvCoverage] = useState<CoveragePoint[]>([]);
  const [svCoverageLoading, setSvCoverageLoading] = useState(false);
  const coverageRefreshRef = useRef<number | null>(null);
  const [immersive, setImmersive] = useState(false);
  const immersiveRef = useRef(false);
  const [svPano, setSvPano] = useState<PanoInfo | null>(null);
  const [svYaw, setSvYaw] = useState(0);
  const [svYawSeq, setSvYawSeq] = useState(0);
  const svYawRef = useRef(0);
  const [svPanoLoading, setSvPanoLoading] = useState(false);
  const svHistoryRef = useRef<Array<{ lat: number; lng: number; yaw: number }>>([]);
  const enterStreetViewRef = useRef<(lon: number, lat: number) => void>(() => {});
  const refreshCoverageRef = useRef<() => void>(() => {});
  /** 「更多工具 → 高清街景」用 ?sv=1 直达街景覆盖模式 */
  const autoStreetViewRef = useRef<() => void>(() => {});
  const [recentYear, setRecentYear] = useState('2025');
  const recentYearRef = useRef('2025');
  const [rotating, setRotating] = useState(false);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [ionToken, setIonToken] = useState('');
  const [ionDraft, setIonDraft] = useState('');
  const [baiduAk, setBaiduAk] = useState('');
  const [baiduDraft, setBaiduDraft] = useState('');
  const [panoLoading, setPanoLoading] = useState(false);
  const [buildingsOn, setBuildingsOn] = useState(false);
  const [buildingsLoading, setBuildingsLoading] = useState(false);
  const [google3DOn, setGoogle3DOn] = useState(false);
  const [google3DLoading, setGoogle3DLoading] = useState(false);
  const [groundMode, setGroundMode] = useState(false);
  const [eyeHeight, setEyeHeight] = useState(80);
  const [exploreOpen, setExploreOpen] = useState(false);
  const [exploring, setExploring] = useState(false);
  const groundModeRef = useRef(false);
  const headingRef = useRef(0);
  const pitchRef = useRef(-0.12);
  const eyeHeightRef = useRef(80);
  const surfaceHeightRef = useRef(0);
  const keysRef = useRef<Set<string>>(new Set());
  const overviewHeightRef = useRef(800);
  const draggingRef = useRef(false);
  const lastMouseRef = useRef({ x: 0, y: 0 });
  const tilesetRef = useRef<Cesium3DTileset | null>(null);
  const googleTilesetRef = useRef<Cesium3DTileset | null>(null);

  /** 按输入过滤国家（中文名或英文名，最多 12 个） */
  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return COUNTRIES.filter((c) => c.n.toLowerCase().includes(q) || c.en.toLowerCase().includes(q)).slice(0, 12);
  }, [search]);

  /** 只查询「服务端是否已配置密钥」，不返回密钥内容 */
  const checkProxyStatus = useCallback(() => {
    setProxyConfigured(null);
    fetch('/api/map/status')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('status'))))
      .then((d: { configured?: boolean }) => setProxyConfigured(Boolean(d.configured)))
      .catch(() => setProxyConfigured(false));
  }, []);

  /** 依据当前图层重设影像（密钥由服务端代理持有，前端无需传参） */
  const applyImagery = useCallback((Cesium: NonNullable<Window['Cesium']>, viewer: CesiumViewer, mode: LayerMode) => {
    layerRef.current = mode;
    viewer.imageryLayers.removeAll();
    viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b3a5e');
    if (mode === 'google') {
      viewer.imageryLayers.addImageryProvider(googleHdProvider(Cesium, googleStyleRef.current));
    } else if (mode === 'recent') {
      viewer.imageryLayers.addImageryProvider(recentSatelliteProvider(Cesium, recentYearRef.current));
      viewer.imageryLayers.addImageryProvider(tiandituProvider(Cesium, 'cia', false));
    } else {
      const baseLayer = mode === 'satellite' ? 'img' : 'vec';
      const labelLayer = mode === 'satellite' ? 'cia' : 'cva';
      viewer.imageryLayers.addImageryProvider(tiandituProvider(Cesium, baseLayer, true));
      viewer.imageryLayers.addImageryProvider(tiandituProvider(Cesium, labelLayer, false));
    }
    applyMaxLevel(viewer, mode === 'google' ? 20 : 18);
  }, []);

  /** 所有飞行/重置场景都保持当前底图的最高可用级别 */
  const syncMaxLevel = useCallback((viewer: CesiumViewer) => {
    applyMaxLevel(viewer, layerRef.current === 'google' ? 20 : 18);
  }, []);

  /** 初始化 Cesium（仅客户端动态加载） */
  useEffect(() => {
    let cancelled = false;
    let viewer: CesiumViewer | null = null;
    let handler: ScreenSpaceEventHandler | null = null;
    let removeMoveEnd: (() => void) | null = null;

    let activeIon = localStorage.getItem(ION_STORAGE) || '';
    setIonToken(activeIon);
    setIonDraft(activeIon);
    const savedBaidu = localStorage.getItem(BAIDU_AK_STORAGE) || '';
    setBaiduAk(savedBaidu);
    setBaiduDraft(savedBaidu);
    if (activeIon && window.Cesium) window.Cesium.Ion.defaultAccessToken = activeIon;

    // 服务端若配置了默认 ion token（本地预览），自动填入，无需手动粘贴；
    // 浏览器已保存的 token 优先，仍保留用户自定义覆盖能力
    if (!activeIon) {
      fetch('/api/map/ion')
        .then((r) => (r.ok ? r.json() : { token: '' }))
        .then((d: { token?: string }) => {
          const t = d.token?.trim() || '';
          if (!t || cancelled) return;
          activeIon = t;
          setIonToken(t);
          setIonDraft(t);
          if (window.Cesium) window.Cesium.Ion.defaultAccessToken = t;
        })
        .catch(() => {
          // 无服务端默认 token 时静默回退到手动输入
        });
    }

    checkProxyStatus();

    loadCesium()
      .then((Cesium) => {
        if (cancelled || !containerRef.current) return;
        viewer = new Cesium.Viewer(containerRef.current, {
          baseLayer: false,
          animation: false,
          timeline: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          shouldAnimate: true,
        });
        viewerRef.current = viewer;
        if (activeIon) Cesium.Ion.defaultAccessToken = activeIon;
        // 防穿模 + 提升瓦片清晰度
        viewer.scene.globe.maximumScreenSpaceError = 1; // 默认 2，调低让 Cesium 尽量加载最高级瓦片，减少拉伸模糊
        viewer.scene.globe.depthTestAgainstTerrain = true; // 开启地表深度检测，避免相机贴地时穿透
        viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50; // 滚轮最小离地 50 米，防止钻到地表以下看到球体内部
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(105, 30, 22_000_000),
        });
        applyImagery(Cesium, viewer, layerRef.current);

        // 点击地球任意位置：停止旋转 → 飞过去并放大
        handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        handler.setInputAction((movement: ScreenMovement) => {
          const v = viewerRef.current;
          if (!v || v.isDestroyed()) return;
          const position = movement.position;
          if (!position) return;
          /** 把屏幕坐标解析成经纬度：地面第一人称视角下 pickEllipsoid 可能打空，需回退到深度拾取 */
          const pickCarto = () => {
            if (groundModeRef.current) {
              try {
                const picked = v.scene.pickPosition(position);
                if (picked) {
                  const c = Cesium.Cartographic.fromCartesian(picked);
                  if (c) return c;
                }
              } catch { /* 深度纹理不可用时忽略 */ }
            }
            const cartesian = v.camera.pickEllipsoid(position);
            if (cartesian) return Cesium.Cartographic.fromCartesian(cartesian);
            try {
              const ray = v.camera.getPickRay(position);
              const hit = ray ? v.scene.globe.pick(ray, v.scene) : undefined;
              if (hit) return Cesium.Cartographic.fromCartesian(hit);
            } catch { /* 无射线交点时忽略 */ }
            return null;
          };
          const carto = pickCarto();
          if (!carto) return;
          const lon = carto.longitude * 180 / Math.PI;
          const lat = carto.latitude * 180 / Math.PI;
          // 街景覆盖模式下：点击地球任意位置直接进入该点的高清街景（Google「点一下看街景」）。
          // 必须放在地面模式的 return 之前，否则第一人称视角下点不进街景。
          if (svModeRef.current) {
            enterStreetViewRef.current(lon, lat);
            return;
          }
          if (groundModeRef.current) return;
          syncMaxLevel(v);
          // 目标高度取当前高度的 35%，最低可到 500 米（村庄/房屋级），越点越近
          const currentH = v.camera.positionCartographic.height;
          const targetH = Math.min(Math.max(currentH * 0.35, 500), 8_000_000);
          setRotating(false);
          v.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(lon, lat, targetH),
            orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
            duration: 1.2,
          });
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        // 地面视角：左键拖动环视（地面模式下禁用 Cesium 默认旋转，避免与行走冲突）
        handler.setInputAction((movement: ScreenMovement) => {
          if (!groundModeRef.current || !movement.position) return;
          setRotating(false);
          draggingRef.current = true;
          lastMouseRef.current = movement.position;
        }, Cesium.ScreenSpaceEventType.LEFT_DOWN);

        handler.setInputAction((movement: ScreenMovement) => {
          if (!groundModeRef.current || !draggingRef.current || !movement.endPosition) return;
          const v = viewerRef.current;
          if (!v || v.isDestroyed()) return;
          const dx = movement.endPosition.x - lastMouseRef.current.x;
          const dy = movement.endPosition.y - lastMouseRef.current.y;
          lastMouseRef.current = movement.endPosition;
          if (!dx && !dy) return;
          headingRef.current += dx * 0.0035;
          pitchRef.current = Math.min(1.45, Math.max(-1.45, pitchRef.current - dy * 0.0035));
          const p = v.camera.positionCartographic;
          v.camera.setView({
            destination: Cesium.Cartesian3.fromRadians(p.longitude, p.latitude, p.height),
            orientation: { heading: headingRef.current, pitch: pitchRef.current, roll: 0 },
          });
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

        handler.setInputAction(() => {
          draggingRef.current = false;
        }, Cesium.ScreenSpaceEventType.LEFT_UP);

        // 视野移动结束后自动刷新蓝色街景覆盖线（防抖 600ms）
        removeMoveEnd = viewer.camera.moveEnd.addEventListener(() => {
          if (!svModeRef.current || viewer?.isDestroyed()) return;
          if (coverageRefreshRef.current) window.clearTimeout(coverageRefreshRef.current);
          coverageRefreshRef.current = window.setTimeout(() => refreshCoverageRef.current(), 600);
        });

        setLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : '3D 引擎加载失败');
        setLoading(false);
      });

    return () => {
      cancelled = true;
      if (coverageRefreshRef.current) window.clearTimeout(coverageRefreshRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      document.getElementById('libretv-pano')?.remove();
      removeMoveEnd?.();
      handler?.destroy();
      tilesetRef.current = null;
      googleTilesetRef.current = null;
      viewer?.destroy();
      viewerRef.current = null;
    };
  }, [applyImagery, checkProxyStatus, syncMaxLevel]);

  /** 从「更多工具 → 高清街景」进入时（/map?sv=1）自动开启街景覆盖模式 */
  useEffect(() => {
    if (loading) return;
    if (new URLSearchParams(window.location.search).get('sv') !== '1') return;
    const t = window.setTimeout(() => autoStreetViewRef.current(), 900);
    return () => window.clearTimeout(t);
  }, [loading]);

  /** 自动旋转 */
  useEffect(() => {
    const Cesium = window.Cesium;
    if (!Cesium) return;
    rotateRef.current = rotating;
    if (!rotating) return;
    const id = window.setInterval(() => {
      if (rotateRef.current && viewerRef.current && !viewerRef.current.isDestroyed()) {
        viewerRef.current.camera.rotate(Cesium.Cartesian3.UNIT_Z, -0.0004);
      }
    }, 30);
    return () => window.clearInterval(id);
  }, [rotating, loading]);

  /**
   * 3D 地球键盘 360° 翻转观看（打开周围实景面板时把键盘让给全景查看器）：
   * - 高空地球视角（> 50km）：WASD / 方向键绕地球 360° 轨道旋转翻转，Q/E 旋转朝向，+/- 缩放，避免俯仰把地球甩出屏幕；
   * - 近地城市视角（<= 50km）：方向键 / WASD 做 360° 视角环视，Q/E 转向，+/- 缩放。
   */
  useEffect(() => {
    if (groundMode || immersive || aroundOpen) return;
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const viewer = viewerRef.current;
      const Cesium = window.Cesium;
      if (!viewer || viewer.isDestroyed() || !Cesium) return;
      const key = e.key.toLowerCase();
      const p = viewer.camera.positionCartographic;
      const orbitMode = p.height > 50_000;
      const orbitStep = Math.max(0.015, Math.min(0.12, p.height / 180_000_000));
      const lookStep = 0.08;

      if (key === '+' || key === '=') {
        e.preventDefault();
        setRotating(false);
        viewer.camera.zoomIn(Math.max(100, p.height * 0.2));
        return;
      }
      if (key === '-' || key === '_') {
        e.preventDefault();
        setRotating(false);
        viewer.camera.zoomOut(Math.max(100, p.height * 0.25));
        return;
      }

      if (orbitMode) {
        if (key === 'arrowleft' || key === 'a') viewer.camera.rotateRight(orbitStep);
        else if (key === 'arrowright' || key === 'd') viewer.camera.rotateLeft(orbitStep);
        else if (key === 'arrowup' || key === 'w') viewer.camera.rotateDown(orbitStep);
        else if (key === 'arrowdown' || key === 's') viewer.camera.rotateUp(orbitStep);
        else if (key === 'q' || key === 'e') {
          viewer.camera.setView({
            destination: Cesium.Cartesian3.fromRadians(p.longitude, p.latitude, p.height),
            orientation: {
              heading: viewer.camera.heading + (key === 'q' ? -lookStep : lookStep),
              pitch: viewer.camera.pitch,
              roll: 0,
            },
          });
        } else return;
        e.preventDefault();
        setRotating(false);
        return;
      }

      let heading = viewer.camera.heading;
      let pitch = viewer.camera.pitch;
      if (key === 'arrowleft' || key === 'a' || key === 'q') heading -= lookStep;
      else if (key === 'arrowright' || key === 'd' || key === 'e') heading += lookStep;
      else if (key === 'arrowup' || key === 'w') pitch = Math.min(1.45, pitch + lookStep);
      else if (key === 'arrowdown' || key === 's') pitch = Math.max(-1.45, pitch - lookStep);
      else return;
      e.preventDefault();
      setRotating(false);
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromRadians(p.longitude, p.latitude, p.height),
        orientation: { heading, pitch, roll: 0 },
      });
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [groundMode, immersive, aroundOpen]);

  /** 地面视角：键盘按下/抬起与 Esc 退出 */
  useEffect(() => {
    if (!groundMode) return;
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e', 'shift', 'escape', '[', ']', 'r'].includes(k)) {
        if (k !== 'shift') e.preventDefault();
      }
      if (k === 'escape') {
        exitGroundView();
        return;
      }
      if (k === 'r') {
        // 走动后重新采样脚下真实高度，避免悬空或钻进 3D 网格下方
        const C = window.Cesium;
        const v = viewerRef.current;
        if (!C || !v || v.isDestroyed()) return;
        const p = v.camera.positionCartographic;
        const has3D = !!(googleTilesetRef.current || tilesetRef.current);
        const apply = (h: number) => {
          if (v.isDestroyed()) return;
          surfaceHeightRef.current = h;
          v.camera.setView({
            destination: C.Cartesian3.fromRadians(p.longitude, p.latitude, h + eyeHeightRef.current),
            orientation: { heading: headingRef.current, pitch: pitchRef.current, roll: 0 },
          });
        };
        const ok = (s: unknown) =>
          typeof s === 'number' && Number.isFinite(s) && (!has3D || s !== 0);
        if (typeof v.scene.sampleHeightMostDetailed === 'function') {
          v.scene
            .sampleHeightMostDetailed([C.Cartographic.fromRadians(p.longitude, p.latitude)])
            .then((res) => {
              const h = res?.[0]?.height;
              if (ok(h)) apply(h as number);
            })
            .catch(() => {});
        } else if (typeof v.scene.sampleHeight === 'function') {
          try {
            const s = v.scene.sampleHeight(C.Cartographic.fromRadians(p.longitude, p.latitude));
            if (ok(s)) apply(s as number);
          } catch {
            // 采样不可用时沿用上次地表高度
          }
        }
        return;
      }
      if (k === '[' || k === ']') {
        const Cesium = window.Cesium;
        const v = viewerRef.current;
        eyeHeightRef.current = Math.min(300, Math.max(1, eyeHeightRef.current + (k === '[' ? -10 : 10)));
        setEyeHeight(eyeHeightRef.current);
        if (Cesium && v && !v.isDestroyed()) {
          const p = v.camera.positionCartographic;
          v.camera.setView({
            destination: Cesium.Cartesian3.fromRadians(
              p.longitude,
              p.latitude,
              surfaceHeightRef.current + eyeHeightRef.current,
            ),
            orientation: { heading: headingRef.current, pitch: pitchRef.current, roll: 0 },
          });
        }
        return;
      }
      keysRef.current.add(k);
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    const clearKeys = () => keysRef.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearKeys);
      keysRef.current.clear();
    };
  }, [groundMode]);

  /** 地面视角：WASD 连续行走 + 方向键/Q/E 360° 自由环视（抬头/低头/转身）+ Shift 加速 */
  useEffect(() => {
    if (!groundMode) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const Cesium = window.Cesium;
      const v = viewerRef.current;
      if (!Cesium || !v || v.isDestroyed()) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const keys = keysRef.current;
      let turn = 0;
      let tilt = 0;
      if (keys.has('q') || keys.has('arrowleft')) turn -= 1.4 * dt;
      if (keys.has('e') || keys.has('arrowright')) turn += 1.4 * dt;
      if (keys.has('arrowup')) tilt += 1.0 * dt;
      if (keys.has('arrowdown')) tilt -= 1.0 * dt;
      let forward = 0;
      let right = 0;
      if (keys.has('w')) forward += 1;
      if (keys.has('s')) forward -= 1;
      if (keys.has('d')) right += 1;
      if (keys.has('a')) right -= 1;
      if (forward || right || turn || tilt) {
        headingRef.current += turn;
        pitchRef.current = Math.min(1.45, Math.max(-1.45, pitchRef.current + tilt));
        const speed = (keys.has('shift') ? 45 : 10) * dt;
        const h = headingRef.current;
        const p = v.camera.positionCartographic;
        const cosLat = Math.max(0.01, Math.cos(p.latitude));
        const dNorth = forward * speed * Math.cos(h) - right * speed * Math.sin(h);
        const dEast = forward * speed * Math.sin(h) + right * speed * Math.cos(h);
        const lat = p.latitude + dNorth / 111320;
        const lon = p.longitude + dEast / (111320 * cosLat);
        v.camera.setView({
          destination: Cesium.Cartesian3.fromRadians(lon, lat, p.height),
          orientation: { heading: h, pitch: pitchRef.current, roll: 0 },
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [groundMode]);

  const saveIon = () => {
    const t = ionDraft.trim();
    localStorage.setItem(ION_STORAGE, t);
    setIonToken(t);
    if (t && window.Cesium) window.Cesium.Ion.defaultAccessToken = t;
  };

  const saveBaidu = () => {
    const t = baiduDraft.trim();
    localStorage.setItem(BAIDU_AK_STORAGE, t);
    setBaiduAk(t);
    setToast(t ? '百度地图 AK 已保存到当前浏览器' : '已清空百度地图 AK');
    window.setTimeout(() => setToast(''), 3000);
  };

  /** 百度全景街景：落地看真实街道/房屋照片（国内合规、覆盖城市道路） */
  const openStreetView = async () => {
    if (!baiduAk) {
      setToast('请在「⚙ 密钥」里填入百度地图 AK，并在控制台开通「全景图」高级服务');
      setKeyOpen(true);
      window.setTimeout(() => setToast(''), 5000);
      return;
    }
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    const p = viewer.camera.positionCartographic;
    const bd = wgs84ToBd09(p.longitude * 180 / Math.PI, p.latitude * 180 / Math.PI);
    setPanoLoading(true);
    try {
      const BMap = await loadBaidu(baiduAk);
      const service = new BMap.PanoramaService();
      const info = await new Promise<BMapApi>((resolve) => {
        service.getPanoramaByLocation(new BMap.Point(bd.lng, bd.lat), (data: BMapApi) => resolve(data));
      });
      if (!info) {
        setToast('这个位置附近没有百度街景覆盖，先把地球点到城市道路上再试');
        window.setTimeout(() => setToast(''), 4500);
        return;
      }
      document.getElementById('libretv-pano')?.remove();
      const overlay = document.createElement('div');
      overlay.id = 'libretv-pano';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000;';
      const stage = document.createElement('div');
      stage.style.cssText = 'position:absolute;inset:0;';
      const close = document.createElement('button');
      close.textContent = '✕ 关闭街景';
      close.style.cssText =
        'position:absolute;top:12px;right:12px;z-index:2;padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.4);background:rgba(0,0,0,.65);color:#fff;font-size:13px;cursor:pointer;';
      overlay.appendChild(stage);
      overlay.appendChild(close);
      document.body.appendChild(overlay);
      const panorama = new BMap.Panorama(stage);
      panorama.setPosition(new BMap.Point(bd.lng, bd.lat));
      panorama.setPov({ heading: 0, pitch: 0 });
      panorama.setZoom(1);
      panorama.setOptions({ linksControl: true, navigationControl: true });
      close.onclick = () => {
        try { panorama.hide(); } catch { /* 全景对象可能已销毁 */ }
        overlay.remove();
      };
    } catch (e) {
      setToast(
        '街景加载失败：' +
          (e instanceof Error ? e.message : '未知错误') +
          '（需在百度控制台开通 JSAPI 全景图服务）',
      );
      window.setTimeout(() => setToast(''), 6000);
    } finally {
      setPanoLoading(false);
    }
  };

  /** 统一检查 ion token，缺失时提示并打开密钥面板 */
  const ensureIon = () => {
    if (!ionToken) {
      setToast('需要先在「⚙ 密钥」里填入免费的 Cesium ion token');
      setKeyOpen(true);
      window.setTimeout(() => setToast(''), 4000);
      return false;
    }
    if (window.Cesium) window.Cesium.Ion.defaultAccessToken = ionToken;
    return true;
  };

  /**
   * 进入第一人称地面视角：站在地表上、视线接近水平（与人站立一致），
   * 必须有真实 3D 几何（Google 实景网格 / OSM 建筑白模）才有立体感；
   * 只有 2D 影像时退回 80 米斜视，避免贴地拉伸成「放大的地图」。
   */
  const enterGroundView = async () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || viewer.isDestroyed()) return;
    const p = viewer.camera.positionCartographic;
    const lon = p.longitude;
    const lat = p.latitude;
    overviewHeightRef.current = p.height;
    headingRef.current = Number.isFinite(viewer.camera.heading) ? viewer.camera.heading : 0;
    setRotating(false);
    groundModeRef.current = true;
    setGroundMode(true);
    viewer.scene.screenSpaceCameraController.enableRotate = false;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 1;
    viewer.camera.frustum.near = 0.05;

    // 没有 3D 几何时，先尝试自动加载 OSM 建筑白模（中国大陆没有 Google 实景 3D）
    let has3D = !!googleTilesetRef.current || !!tilesetRef.current;
    if (!has3D && ionToken) has3D = await startBuildings();
    if (!groundModeRef.current) return; // 加载期间用户已退出

    const useGoogle = !!googleTilesetRef.current;
    pitchRef.current = has3D ? GROUND_PITCH : FLAT_PITCH;
    eyeHeightRef.current = has3D ? GROUND_EYE_HEIGHT : FLAT_EYE_HEIGHT;
    setEyeHeight(eyeHeightRef.current);
    applyGroundStyle(Cesium, viewer, has3D);

    const descend = (surfaceHeight: number) => {
      const v = viewerRef.current;
      if (!v || v.isDestroyed() || !groundModeRef.current) return;
      surfaceHeightRef.current = surfaceHeight;
      v.camera.flyTo({
        destination: Cesium.Cartesian3.fromRadians(lon, lat, surfaceHeight + eyeHeightRef.current),
        orientation: { heading: headingRef.current, pitch: pitchRef.current, roll: 0 },
        duration: 1.4,
        complete: () => {
          setToast(
            useGoogle
              ? '第一人称 · Google 实景 3D：站在真实地表上看房屋 · WASD 移动 / 鼠标拖动环视 / R 重新贴地 / Esc 退出'
              : has3D
                ? '第一人称 · OSM 3D 建筑：白模有立体感但不是照片贴图 · WASD 移动 / 鼠标拖动环视 / R 重新贴地 / Esc 退出'
                : '当前只有 2D 影像，贴地会拉伸变糊：已抬到 80 米斜视；填入 ion token 可自动加载房屋白模，或用「📷 街景」看真实照片',
          );
          window.setTimeout(() => setToast(''), 6000);
        },
      });
    };

    /**
     * 采样 3D Tiles 真实地表高度。Google 实景网格是边看边流式加载的，
     * 必须用 sampleHeightMostDetailed（会等待最高细节瓦片渲染）反复采样，
     * 拿到有效高度后再落到人眼高度，否则会钻到 3D 网格下方看到黑底/线框。
     */
    const sample = async (attempt = 0) => {
      const v = viewerRef.current;
      if (!v || v.isDestroyed() || !groundModeRef.current) return;
      let surfaceHeight: number | undefined;
      if (typeof v.scene.sampleHeightMostDetailed === 'function') {
        try {
          const carto = Cesium.Cartographic.fromRadians(lon, lat);
          const res = await v.scene.sampleHeightMostDetailed([carto]);
          const h = res?.[0]?.height;
          if (typeof h === 'number' && Number.isFinite(h)) surfaceHeight = h;
        } catch {
          // 采样失败时下一轮重试
        }
      }
      if (!v || v.isDestroyed() || !groundModeRef.current) return;
      if (surfaceHeight === undefined && v.scene.pickPositionSupported) {
        try {
          const canvas = v.scene.canvas;
          const center = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
          const hit = v.scene.pickPosition(center);
          if (hit) {
            const carto = Cesium.Cartographic.fromCartesian(hit);
            if (carto && Number.isFinite(carto.height)) surfaceHeight = carto.height;
          }
        } catch {
          // 实景网格尚未覆盖当前点时下一轮重试
        }
      }
      // 高度为 0/undefined 说明 3D 网格还没加载出来，不是真实地面
      if (has3D && (surfaceHeight === undefined || surfaceHeight === 0) && attempt < 12) {
        if (attempt === 0) setToast('正在读取真实地表高度，避免站进地面里…');
        await new Promise((r) => window.setTimeout(r, 400));
        await sample(attempt + 1);
        return;
      }
      if (surfaceHeight === undefined || (has3D && surfaceHeight === 0)) {
        // 采样始终失败：抬到安全高度，至少能看到已加载的 3D 街区
        eyeHeightRef.current = FLAT_EYE_HEIGHT;
        pitchRef.current = FLAT_PITCH;
        setEyeHeight(FLAT_EYE_HEIGHT);
        setToast('地表高度读取超时：已抬到 80 米，按 R 可重新贴地');
        window.setTimeout(() => setToast(''), 5000);
      }
      descend(surfaceHeight ?? 0);
    };

    // 若当前不是俯视且开了实景 3D，先临时俯视采样真实地表高度
    if (googleTilesetRef.current && viewer.camera.pitch > -0.8) {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromRadians(lon, lat, 300),
        orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        duration: 0.8,
        complete: () => window.setTimeout(sample, 600),
      });
    } else {
      sample();
    }
  };

  /** 退出地面视角，回到俯视 */
  const exitGroundView = () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    groundModeRef.current = false;
    setGroundMode(false);
    keysRef.current.clear();
    draggingRef.current = false;
    if (!Cesium || !viewer || viewer.isDestroyed()) return;
    restoreGroundStyle(Cesium, viewer);
    viewer.scene.screenSpaceCameraController.enableRotate = true;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 50;
    viewer.camera.frustum.near = 1;
    const p = viewer.camera.positionCartographic;
    const height = Math.max(overviewHeightRef.current || 800, 300);
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromRadians(p.longitude, p.latitude, height),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: 1.2,
    });
  };

  /** 关闭实景 3D，恢复天地图底图 */
  const stopGoogle3D = () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (viewer && googleTilesetRef.current) {
      viewer.scene.primitives.remove(googleTilesetRef.current);
      googleTilesetRef.current = null;
    }
    if (Cesium && viewer && !viewer.isDestroyed()) {
      viewer.scene.globe.show = true;
      applyImagery(Cesium, viewer, layer);
    }
    setGoogle3DOn(false);
  };

  /** 关闭 OSM 建筑白模 */
  const stopBuildings = () => {
    const viewer = viewerRef.current;
    if (viewer && tilesetRef.current) {
      viewer.scene.primitives.remove(tilesetRef.current);
      tilesetRef.current = null;
    }
    setBuildingsOn(false);
  };

  /** 开启 Google 实景 3D：带真实照片贴图的房屋/岛屿网格，是 Google Maps 同源的 3D 数据 */
  const startGoogle3D = async (): Promise<boolean> => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || viewer.isDestroyed()) return false;
    if (googleTilesetRef.current) return true;
    if (!ensureIon()) return false;
    if (buildingsOn) stopBuildings(); // 白模与实景网格不叠加
    setGoogle3DLoading(true);
    try {
      Cesium.Ion.defaultAccessToken = ionToken;
      // 网络不通时 createGooglePhotorealistic3DTileset 会一直 pending，必须加超时
      const tileset = await Promise.race([
        Cesium.createGooglePhotorealistic3DTileset({
          onlyUsingWithGoogleGeocoder: true,
          maximumScreenSpaceError: 8,
        }),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('连接超时（需代理可访问 Google）')), 10_000),
        ),
      ]);
      if (viewer.isDestroyed()) return false;
      viewer.scene.primitives.add(tileset);
      googleTilesetRef.current = tileset;
      // 实景网格自带地表与建筑贴图，隐藏天地图底图避免相互遮挡
      viewer.scene.globe.show = false;
      viewer.imageryLayers.removeAll();
      setGoogle3DOn(true);
      setToast('实景 3D 已开启 · 数据来源 Google，请保留画面右下角版权标注');
      window.setTimeout(() => setToast(''), 4500);
      return true;
    } catch (e) {
      setToast(
        '实景 3D 加载失败：' +
          (e instanceof Error ? e.message : '请检查 ion token') +
          `（需包含资产 ${GOOGLE_3D_ASSET_ID}，且浏览器需能走代理访问 Google）`,
      );
      window.setTimeout(() => setToast(''), 6000);
      return false;
    } finally {
      setGoogle3DLoading(false);
    }
  };

  /** 开关 Google 实景 3D */
  const toggleGoogle3D = async () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (groundModeRef.current) exitGroundView();
    if (google3DOn) {
      stopGoogle3D();
      return;
    }
    await startGoogle3D();
  };

  /** 加载 OSM Buildings 全球 3D 建筑白模（需 ion token）；不改动地面视角状态 */
  const startBuildings = async () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || viewer.isDestroyed()) return false;
    if (tilesetRef.current) return true;
    if (!ionToken) {
      setToast('国内看不到 Google 实景 3D；想看房屋请在「⚙ 密钥」填入 ion token 加载 OSM 建筑');
      setKeyOpen(true);
      window.setTimeout(() => setToast(''), 5000);
      return false;
    }
    if (google3DOn) stopGoogle3D(); // 实景网格与白模二选一

    setBuildingsLoading(true);
    try {
      Cesium.Ion.defaultAccessToken = ionToken;
      const tileset = await Cesium.Cesium3DTileset.fromIonAssetId(OSM_BUILDINGS_ASSET_ID, {
        maximumScreenSpaceError: 16,
      });
      if (viewer.isDestroyed()) return false;
      // 建筑上色：按高度渐变，浅蓝到青色，避免纯灰难看
      tileset.style = new Cesium.Cesium3DTileStyle({
        color: {
          conditions: [
            ["${feature['cesium#estimatedHeight']} > 200", 'color("#1d6fa5", 0.9)'],
            ["${feature['cesium#estimatedHeight']} > 80", 'color("#2e9bd6", 0.85)'],
            ['true', 'color("#7ec8e3", 0.8)'],
          ],
        },
      });
      viewer.scene.primitives.add(tileset);
      tilesetRef.current = tileset;
      setBuildingsOn(true);
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : '请检查 ion token 是否有效';
      const hint = /403|Forbidden/i.test(msg)
        ? '当前 Cesium ion token 权限受限（403），请在「⚙ 密钥」更换包含当前域名授权的 token'
        : '3D 建筑加载失败：' + msg;
      showToast(hint, 6000);
      return false;
    } finally {
      setBuildingsLoading(false);
    }
  };

  /** 开关 OSM Buildings 全球 3D 建筑白模（需 ion token） */
  const toggleBuildings = async () => {
    if (!viewerRef.current) return;
    if (groundModeRef.current) exitGroundView();
    if (buildingsOn) {
      stopBuildings();
      return;
    }
    await startBuildings();
  };

  /**
   * 三维探索：一键飞到 Google 实景 3D 覆盖区，并直接进入第一人称地面视角。
   * 大陆没有 Google 实景 3D 覆盖，那里只能退回 OSM 白模或「📷 街景」。
   */
  const exploreTo = async (spot: ExploreSpot) => {
    setExploreOpen(false);
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer) return;
    if (groundModeRef.current) exitGroundView();
    if (!ensureIon()) return;
    setExploring(true);
    setToast('正在进入三维探索…');
    let mode: 'google' | 'osm' = 'google';
    // 中国大陆没有 Google 实景 3D 覆盖，直接用 OSM 白模，避免无谓等待
    let ok = spot.cn ? false : await startGoogle3D();
    if (!ok || !googleTilesetRef.current) {
      ok = await startBuildings();
      mode = 'osm';
    }
    if (!ok) {
      setToast('三维探索需要 ion token；实景 3D 还需浏览器走代理访问 Google。请到「⚙ 密钥」检查');
      setExploring(false);
      window.setTimeout(() => setToast(''), 6000);
      return;
    }
    // 先俯视到目标上方，等 3D 瓦片加载完再落地，避免直接站进未加载的空洞里
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(spot.lon, spot.lat, 400),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: 2,
      complete: () => {
        window.setTimeout(() => {
          setExploring(false);
          setToast(
            mode === 'google'
              ? `📍 ${spot.n} · Google 实景 3D，第一人称站在街上看`
              : spot.cn
                ? `📍 ${spot.n} · OSM 3D 建筑第一人称（真实街道照片请用「📷 街景」）`
                : `📍 ${spot.n} · OSM 3D 建筑（实景 3D 未开启，用白模代替）`,
          );
          window.setTimeout(() => setToast(''), 5000);
          void enterGroundView();
        }, 2000);
      },
    });
  };

  const changeLayer = (mode: LayerMode) => {
    if (groundModeRef.current) exitGroundView();
    layerRef.current = mode;
    setLayer(mode);
    if (google3DOn) stopGoogle3D();
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (Cesium && viewer) applyImagery(Cesium, viewer, mode);
    if (mode === 'google') {
      setToast('Google 高清 · 境外 Google Maps 原版瓦片（最高 20 级）；中国及周边自动走天地图');
      window.setTimeout(() => setToast(''), 4500);
    } else if (mode === 'recent') {
      setToast(`近期卫星 ${recentYearRef.current} · Sentinel-2 10m 无云影像；中国及周边仍用天地图`);
      window.setTimeout(() => setToast(''), 4500);
    }
  };

  const changeGoogleStyle = (style: 's' | 'y' | 'm') => {
    googleStyleRef.current = style;
    setGoogleStyle(style);
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (Cesium && viewer) applyImagery(Cesium, viewer, 'google');
  };

  const changeRecentYear = (year: string) => {
    recentYearRef.current = year;
    setRecentYear(year);
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (Cesium && viewer) applyImagery(Cesium, viewer, 'recent');
  };

  /** 根据当前相机位置拼 Google Maps 原版嵌入地址（含 3D / 街景 / 实景） */
  const buildGoogleMapsUrl = () => {
    const viewer = viewerRef.current;
    if (!viewer) return '';
    const p = viewer.camera.positionCartographic;
    const lon = (p.longitude * 180) / Math.PI;
    const lat = (p.latitude * 180) / Math.PI;
    const zoom = Math.max(2, Math.min(21, Math.round(Math.log2(56_000_000 / Math.max(p.height, 20)))));
    return `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}&z=${zoom}&output=embed`;
  };

  const openGoogleMaps = () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const p = viewer.camera.positionCartographic;
    const lon = (p.longitude * 180) / Math.PI;
    const lat = (p.latitude * 180) / Math.PI;
    if (inChinaBox(lon, lat)) {
      setToast('中国及周边按底图合规要求使用天地图 / 百度街景，不跳转 Google Maps');
      window.setTimeout(() => setToast(''), 4000);
      return;
    }
    const url = buildGoogleMapsUrl();
    gmapsOpenRef.current = true;
    setGmapsUrl(url);
  };

  const closeGoogleMaps = () => {
    gmapsOpenRef.current = false;
    setGmapsUrl('');
  };

  /** 查看当前位置周围的 Google 街景实景照片（360° + 附近点位） */
  const openAroundPhotos = async () => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const p = viewer.camera.positionCartographic;
    const lon = (p.longitude * 180) / Math.PI;
    const lat = (p.latitude * 180) / Math.PI;
    if (inChinaBox(lon, lat)) {
      setToast('中国及周边按底图合规要求使用天地图；真实街道照片请点「📷 街景」（百度全景）');
      window.setTimeout(() => setToast(''), 4500);
      return;
    }
    setAroundOpen(true);
    setAroundLoading(true);
    setAroundData(null);
    setAroundPano(null);
    try {
      const res = await fetch(`/api/map/streetview?lat=${lat.toFixed(6)}&lng=${lon.toFixed(6)}`);
      const data = (await res.json()) as StreetViewData;
      setAroundData(data);
      if (data.ok && data.points?.length) {
        const first = data.points[0];
        setAroundPano({ id: first.id, yaw: data.nearest?.heading ?? first.bearing });
      }
    } catch {
      setAroundData({ ok: false, message: '周围实景照片加载失败，请稍后重试' });
    } finally {
      setAroundLoading(false);
    }
  };

  const aroundPoint = aroundData?.points?.find((p) => p.id === aroundPano?.id);
  const aroundHeading = aroundData?.nearest && aroundData.nearest.id === aroundPano?.id
    ? (aroundData.nearest.heading ?? 0)
    : (aroundPoint?.bearing ?? 0);

  /** 把街景覆盖点画成 Google Maps 那样的蓝色点线（点击即进入街景） */
  const drawCoverage = useCallback((points: CoveragePoint[]) => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || viewer.isDestroyed()) return;
    viewer.entities.removeAll();
    if (!svModeRef.current || points.length === 0) return;
    const blue = Cesium.Color.fromCssColorString('#1a73e8');
    const white = Cesium.Color.fromCssColorString('#ffffff');
    const linked = new Set<string>();
    const metric = (a: CoveragePoint, b: CoveragePoint) =>
      Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      let best: CoveragePoint | null = null;
      let bestD = 32;
      for (let j = 0; j < points.length; j++) {
        if (i === j) continue;
        const d = metric(a, points[j]);
        if (d < bestD) { bestD = d; best = points[j]; }
      }
      if (!best) continue;
      const key = [a.id, best.id].sort().join(':');
      if (linked.has(key)) continue;
      linked.add(key);
      viewer.entities.add({
        polyline: {
          positions: [
            Cesium.Cartesian3.fromDegrees(a.lng, a.lat, 8),
            Cesium.Cartesian3.fromDegrees(best.lng, best.lat, 8),
          ],
          width: 3,
          material: blue,
        },
      });
    }
    for (const p of points) {
      viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(p.lng, p.lat, 10),
        point: {
          pixelSize: 7,
          color: blue,
          outlineColor: white,
          outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }
  }, []);

  useEffect(() => {
    drawCoverage(svCoverage);
  }, [svCoverage, svMode, drawCoverage]);

  /** 拉取当前视野附近的 Google 街景覆盖点（z17 覆盖瓦片，服务端并发代理） */
  const refreshCoverage = useCallback(async () => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    const p = viewer.camera.positionCartographic;
    const lon = (p.longitude * 180) / Math.PI;
    const lat = (p.latitude * 180) / Math.PI;
    if (inChinaBox(lon, lat)) { setSvCoverage([]); return; }
    const radius = Math.max(200, Math.min(900, Math.round(p.height * 0.55)));
    setSvCoverageLoading(true);
    try {
      const res = await fetch(`/api/map/streetview/coverage?lat=${lat.toFixed(6)}&lng=${lon.toFixed(6)}&radius=${radius}`);
      const d = (await res.json()) as { ok?: boolean; points?: CoveragePoint[] };
      setSvCoverage(d.ok && d.points ? d.points : []);
    } catch {
      setSvCoverage([]);
    } finally {
      setSvCoverageLoading(false);
    }
  }, []);
  refreshCoverageRef.current = refreshCoverage;

  const showToast = useCallback((msg: string, duration = 4500) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast('');
      toastTimerRef.current = null;
    }, duration);
  }, []);

  /** 手机触控辅助：在第一人称模式下步进移动或调整高度 */
  const stepGroundMove = (forward: number, right: number, turn = 0) => {
    const Cesium = window.Cesium;
    const v = viewerRef.current;
    if (!Cesium || !v || v.isDestroyed() || !groundModeRef.current) return;
    headingRef.current += turn;
    const h = headingRef.current;
    const p = v.camera.positionCartographic;
    const cosLat = Math.max(0.01, Math.cos(p.latitude));
    const step = 12;
    const dNorth = forward * step * Math.cos(h) - right * step * Math.sin(h);
    const dEast = forward * step * Math.sin(h) + right * step * Math.cos(h);
    const lat = p.latitude + dNorth / 111320;
    const lon = p.longitude + dEast / (111320 * cosLat);
    v.camera.setView({
      destination: Cesium.Cartesian3.fromRadians(lon, lat, p.height),
      orientation: { heading: h, pitch: pitchRef.current, roll: 0 },
    });
  };

  const adjustGroundHeight = (delta: number) => {
    const Cesium = window.Cesium;
    const v = viewerRef.current;
    eyeHeightRef.current = Math.min(300, Math.max(1, eyeHeightRef.current + delta));
    setEyeHeight(eyeHeightRef.current);
    if (Cesium && v && !v.isDestroyed()) {
      const p = v.camera.positionCartographic;
      v.camera.setView({
        destination: Cesium.Cartesian3.fromRadians(
          p.longitude,
          p.latitude,
          surfaceHeightRef.current + eyeHeightRef.current,
        ),
        orientation: { heading: headingRef.current, pitch: pitchRef.current, roll: 0 },
      });
    }
  };

  /** 街景覆盖 / 点入模式开关 */
  const toggleStreetViewMode = () => {
    const next = !svModeRef.current;
    svModeRef.current = next;
    setSvMode(next);
    if (!next) {
      setSvCoverage([]);
      showToast('已退出街景覆盖模式，点击地球恢复飞行放大');
      return;
    }
    const viewer = viewerRef.current;
    if (viewer && !viewer.isDestroyed()) {
      const p = viewer.camera.positionCartographic;
      if (inChinaBox((p.longitude * 180) / Math.PI, (p.latitude * 180) / Math.PI)) {
        // 合规区域内不留一个「已开启但无覆盖」的假状态
        svModeRef.current = false;
        setSvMode(false);
        showToast('中国及周边按合规要求使用天地图；真实街道照片请点「📷 街景」（百度全景）');
        return;
      }
    }
    showToast('🟦 街景覆盖模式：蓝色点线为 Google 街景覆盖，点击蓝点或地球任意位置即可进入高清街景');
    void refreshCoverage();
  };

  /** 核心：给定坐标，打开全屏高清 360° 街景（含相邻点位，可沿路前进/后退） */
  const loadPanoAt = useCallback(async (lat: number, lng: number, yaw?: number, keepHistory = false) => {
    immersiveRef.current = true;
    setImmersive(true);
    setAroundOpen(false);
    setSvPanoLoading(true);
    if (!keepHistory) {
      setSvPano(null);
      svHistoryRef.current = [];
    }
    try {
      const res = await fetch(`/api/map/streetview/pano?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`);
      const d = (await res.json()) as { ok?: boolean; pano?: PanoInfo; message?: string };
      if (d.ok && d.pano) {
        setSvPano(d.pano);
        const y = yaw ?? d.pano.heading;
        svYawRef.current = y;
        setSvYaw(y);
      } else {
        setSvPano(null);
        showToast(d.message || '该位置暂无 Google 街景覆盖，试试蓝色覆盖点或城市道路');
      }
    } catch {
      setSvPano(null);
      showToast('高清街景加载失败，请稍后重试');
    } finally {
      setSvPanoLoading(false);
    }
  }, []);
  enterStreetViewRef.current = (lon, lat) => { void loadPanoAt(lat, lon); };

  autoStreetViewRef.current = () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || viewer.isDestroyed()) return;
    // 先定位到境外有街景覆盖的城市，再打开蓝色覆盖线，避免全球视角下无覆盖
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(139.7671, 35.6812, 350),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    });
    syncMaxLevel(viewer);
    if (!svModeRef.current) toggleStreetViewMode();
  };

  /** 沿道路前进到某个相邻点位（Google 街景里的箭头） */
  const navigatePano = (link: PanoLink) => {
    if (!svPano) return;
    svHistoryRef.current.push({ lat: svPano.lat, lng: svPano.lng, yaw: svYawRef.current });
    setSvPano(null);
    void loadPanoAt(link.lat, link.lng, link.yaw, true);
  };

  /** 按当前朝向前进 / 原路后退 */
  const navigateByYaw = (back = false) => {
    if (!svPano?.links?.length) return;
    const target = svYawRef.current + (back ? 180 : 0);
    const diff = (l: PanoLink) => Math.abs((((l.yaw - target + 540) % 360) + 360) % 360 - 180);
    const best = [...svPano.links].sort((a, b) => diff(a) - diff(b))[0];
    if (best && diff(best) <= 80) navigatePano(best);
    else showToast(back ? '身后没有可后退的街景点' : '当前朝向没有可前进的街景点，拖动环视找路面箭头');
  };

  const goBackPano = () => {
    const prev = svHistoryRef.current.pop();
    if (prev) { setSvPano(null); void loadPanoAt(prev.lat, prev.lng, prev.yaw, true); }
    else showToast('已经回到起点');
  };

  const closeImmersive = () => {
    immersiveRef.current = false;
    setImmersive(false);
    setSvPano(null);
  };

  /** 图库里点「全屏高清」：直接进入当前选中全景的 4K 街景 */
  const openImmersiveFromAround = () => {
    const pt = aroundData?.nearest && aroundData.nearest.id === aroundPano?.id
      ? aroundData.nearest
      : aroundPoint;
    if (pt) void loadPanoAt(pt.lat, pt.lng, aroundHeading);
    else showToast('请先选择一个周围点位');
  };

  useEffect(() => {
    if (!immersive) return;
    const down = (e: KeyboardEvent) => {
      // ArrowUp / ArrowDown 留给 PanoViewer 做上下俯仰环视，避免与沿路前进冲突
      if (e.key === 'Escape') { e.preventDefault(); closeImmersive(); }
      else if (e.key === 'PageUp') { e.preventDefault(); navigateByYaw(false); }
      else if (e.key === 'PageDown') { e.preventDefault(); goBackPano(); }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [immersive, svPano]);

  const flyTo = (lon: number, lat: number, height: number) => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer) return;
    syncMaxLevel(viewer);
    setRotating(false);
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: 1.8,
      complete: () => {
        if (gmapsOpenRef.current) setGmapsUrl(buildGoogleMapsUrl());
      },
    });
  };

  /** 搜索选中某国：飞往并关闭搜索框 */
  const selectCountry = (c: (typeof COUNTRIES)[number]) => {
    flyTo(c.lon, c.lat, c.h);
    setSearch(c.n);
    setSearchOpen(false);
    recordMemory({
      id: `map:${c.n}`,
      kind: 'map',
      title: c.n,
      detail: `世界实景地图探索（${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}）`,
      tag: '世界地图',
      href: '/map',
    });
  };

  /** 一键放大到当前视野中心的村庄级视角 */
  const flyToVillage = () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer) return;
    const canvas = viewer.scene.canvas;
    const cartesian = viewer.camera.pickEllipsoid({
      x: canvas.clientWidth / 2,
      y: canvas.clientHeight / 2,
    });
    if (!cartesian) return;
    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    if (!carto) return;
    const lon = carto.longitude * 180 / Math.PI;
    const lat = carto.latitude * 180 / Math.PI;
    syncMaxLevel(viewer);
    setRotating(false);
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, 800),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
      duration: 1.6,
    });
  };

  const resetView = () => {
    const Cesium = window.Cesium;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer) return;
    syncMaxLevel(viewer);
    setRotating(false);
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(105, 30, 22_000_000),
      duration: 1.2,
    });
  };

  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <main className="relative w-full flex-1 min-h-0">
      <div ref={containerRef} className="absolute inset-0" />

      {/* 顶部信息条：手机端自动折叠次要工具，避免按钮遮住地球 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 p-2.5 sm:p-4 md:flex-row md:flex-wrap md:items-start md:justify-between">
        <div className="pointer-events-auto w-full md:max-w-xs rounded-xl border border-line bg-surface/90 px-3 py-2 shadow-lg backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-sm font-semibold text-content">🌍 世界地球仪</h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${helpOpen ? 'border-accent bg-accent/15 text-accent' : 'border-line text-muted hover:text-content'}`}
                onClick={() => setHelpOpen((v) => !v)}
                title="操作说明"
              >
                ⓘ 说明
              </button>
              <button
                type="button"
                className={`btn btn-sm md:hidden ${groundMode ? 'btn-primary' : ''}`}
                onClick={groundMode ? exitGroundView : () => void enterGroundView()}
              >
                {groundMode ? '🚁 俯视' : '🚶 地面'}
              </button>
              <button
                type="button"
                className={`btn btn-sm md:hidden ${mobileToolsOpen ? 'btn-primary' : ''}`}
                onClick={() => setMobileToolsOpen((v) => !v)}
                aria-expanded={mobileToolsOpen}
              >
                {mobileToolsOpen ? '收起' : '🛠 工具'}
              </button>
            </div>
          </div>
          <div className="relative mt-2">
            <input
              className="input w-full"
              placeholder="搜索国家定位（含小国，中英文均可）"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults[0]) selectCountry(searchResults[0]);
                if (e.key === 'Escape') setSearchOpen(false);
              }}
            />
            {searchOpen && search.trim() && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-2xl">
                {searchResults.length > 0 ? (
                  searchResults.map((c) => (
                    <button
                      key={c.en}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-content hover:bg-secondary"
                      onClick={() => selectCountry(c)}
                    >
                      <span>{c.n}</span>
                      <span className="text-faint">{c.en}</span>
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-2 text-xs text-muted">未找到，试试英文名或简称</div>
                )}
              </div>
            )}
          </div>
          {helpOpen && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              方向键 / WASD 可做 360° 环视；「🚶 地面视角」进入第一人称（WASD 移动，鼠标拖动环视，Q/E 转向，Esc 退出）；「🟦 点入街景」与「🖼 周围图片」可看 360° 实景照片；中国及周边自动切天地图合规底图。
            </p>
          )}
        </div>
        <div
          className={`pointer-events-auto flex-wrap gap-1.5 md:flex md:max-w-[calc(100%-21rem)] md:justify-end ${
            mobileToolsOpen
              ? 'flex max-h-[42vh] overflow-y-auto rounded-xl border border-line bg-surface/95 p-2 shadow-xl backdrop-blur md:max-h-none md:overflow-visible md:border-0 md:bg-transparent md:p-0 md:shadow-none'
              : 'hidden'
          }`}
        >
          <button
            className={`btn btn-sm ${layer === 'google' ? 'btn-primary' : ''}`}
            onClick={() => changeLayer('google')}
            title="Google Maps 高清影像：境外最高 20 级，中国及周边自动走天地图"
          >
            🇬 Google 高清
          </button>
          {layer === 'google' && (
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface/90 px-1.5 py-0.5 text-[10px] text-faint">
              {([['y', '混合'], ['s', '卫星'], ['m', '街道']] as const).map(([st, label]) => (
                <button
                  key={st}
                  className={`rounded px-1.5 py-0.5 ${googleStyle === st ? 'bg-accent/20 text-accent' : 'hover:text-content'}`}
                  onClick={() => changeGoogleStyle(st)}
                  title={`Google ${label}图层`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button
            className={`btn btn-sm ${layer === 'satellite' ? 'btn-primary' : ''}`}
            onClick={() => changeLayer('satellite')}
            title="天地图卫星影像"
          >
            卫星
          </button>
          <button
            className={`btn btn-sm ${layer === 'recent' ? 'btn-primary' : ''}`}
            onClick={() => changeLayer('recent')}
            title="近期卫星：境外用 Sentinel-2 2025 年度无云影像（10m，比天地图境外旧图新）；中国及周边仍用天地图"
          >
            🛰 近期卫星
          </button>
          {layer === 'recent' && (
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface/90 px-1.5 py-0.5 text-[10px] text-faint">
              {['2025', '2024', '2023'].map((y) => (
                <button
                  key={y}
                  className={`rounded px-1.5 py-0.5 ${recentYear === y ? 'bg-accent/20 text-accent' : 'hover:text-content'}`}
                  onClick={() => changeRecentYear(y)}
                  title={`切换 ${y} 年 Sentinel-2 无云镶嵌`}
                >
                  {y}
                </button>
              ))}
            </div>
          )}
          <button
            className={`btn btn-sm ${layer === 'vector' ? 'btn-primary' : ''}`}
            onClick={() => changeLayer('vector')}
            title="矢量地图"
          >
            矢量
          </button>
          <button
            className={`btn btn-sm ${rotating ? 'btn-primary' : ''}`}
            onClick={() => setRotating((v) => !v)}
            title="自动旋转"
          >
            {rotating ? '⏸ 停止' : '▶ 旋转'}
          </button>
          <button className="btn btn-sm" onClick={flyToVillage} title="一键放大到村庄级（当前视野中心）">
            🏠 村庄级
          </button>
          <div className="relative">
            <button
              className={`btn btn-sm ${exploreOpen ? 'btn-primary' : ''}`}
              onClick={() => setExploreOpen((v) => !v)}
              disabled={exploring}
              title="三维地图探索：飞到有真实 3D 建筑的街区，直接落到地面用第一人称视角看"
            >
              {exploring ? '⏳ 探索中' : '🧊 三维探索'}
            </button>
            {exploreOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 max-h-[60vh] w-52 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-2xl">
                <p className="px-2 py-1.5 text-[10px] leading-relaxed text-faint">
                  境外 · Google 实景 3D（照片级，需代理）
                </p>
                {THREED_SPOTS.filter((s) => !s.cn).map((s) => (
                  <button
                    key={s.n}
                    className="flex w-full rounded-lg px-2 py-1.5 text-left text-xs text-content hover:bg-secondary"
                    onClick={() => void exploreTo(s)}
                  >
                    {s.n}
                  </button>
                ))}
                <div className="my-1 border-t border-line" />
                <p className="px-2 py-1.5 text-[10px] leading-relaxed text-faint">
                  国内 · OSM 3D 建筑白模（真实街道照用「📷 街景」）
                </p>
                {THREED_SPOTS.filter((s) => s.cn).map((s) => (
                  <button
                    key={s.n}
                    className="flex w-full rounded-lg px-2 py-1.5 text-left text-xs text-content hover:bg-secondary"
                    onClick={() => void exploreTo(s)}
                  >
                    {s.n}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className={`btn btn-sm ${groundMode ? 'btn-primary' : ''}`}
            onClick={groundMode ? exitGroundView : () => void enterGroundView()}
            title="第一人称地面视角：站在地表上平视 3D 建筑；WASD 移动、鼠标拖动环视、Q/E 转向、[ / ] 调高度、R 重新贴地、Shift 加速、Esc 退出"
          >
            {groundMode ? '🚁 返回俯视' : '🚶 地面视角'}
          </button>
          <button
            className="btn btn-sm"
            onClick={openStreetView}
            disabled={panoLoading}
            title="百度全景街景：落地看真实街道/房屋照片（需自己申请百度 AK 并开通全景图服务）"
          >
            {panoLoading ? '⏳ 街景中' : '📷 街景'}
          </button>
          <button
            className={`btn btn-sm ${aroundOpen ? 'btn-primary' : ''}`}
            onClick={() => void openAroundPhotos()}
            disabled={aroundLoading}
            title="查看当前位置周围的 Google 街景真实照片：360° 环视 + 附近点位图库（境外，中国区域请用百度街景）"
          >
            {aroundLoading ? '⏳ 找照片' : '🖼 周围图片'}
          </button>
          <button
            className={`btn btn-sm ${svMode ? 'btn-primary' : ''}`}
            onClick={toggleStreetViewMode}
            title="街景覆盖（Google Maps 蓝线）：显示可看街景的道路，点击蓝点或地球任意位置直接走进高清街景；Esc 退出"
          >
            {svCoverageLoading ? '⏳ 覆盖中' : svMode ? '🟦 街景✓' : '🟦 点入街景'}
          </button>
          <button
            className="btn btn-sm"
            onClick={openGoogleMaps}
            title="直接嵌入 google.com/maps 原版（含 3D 建筑、街景、最清晰实景）；中国及周边按合规要求不可用"
          >
            🗺 Google 原版
          </button>
          <button
            className={`btn btn-sm ${google3DOn ? 'btn-primary' : ''}`}
            onClick={toggleGoogle3D}
            disabled={google3DLoading}
            title="Google 实景 3D：带真实照片贴图的房屋与小岛（需有效 ion token，社区免费额度）"
          >
            {google3DLoading ? '⏳ 实景中' : google3DOn ? '🌐 实景✓' : '🌐 实景3D'}
          </button>
          <button
            className={`btn btn-sm ${buildingsOn ? 'btn-primary' : ''}`}
            onClick={toggleBuildings}
            disabled={buildingsLoading}
            title="叠加全球 3D 建筑白模（需 Cesium ion token，放大到城市才可见）"
          >
            {buildingsLoading ? '⏳ 加载中' : buildingsOn ? '🏢 建筑✓' : '🏢 3D建筑'}
          </button>
          <button className="btn btn-sm" onClick={resetView} title="重置视角">
            ⟲ 重置
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => setKeyOpen((v) => !v)} title="地图密钥设置">
            ⚙ 密钥
          </button>
        </div>
      </div>

      {/* 密钥设置面板 */}
      {keyOpen && (
        <div className="absolute right-3 top-16 z-20 w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-line bg-surface p-4 shadow-2xl">
          <div className="flex items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold text-content">地图密钥</h2>
            <button
              className="text-[11px] text-muted hover:text-content"
              onClick={() => setShowSecrets((v) => !v)}
              title={showSecrets ? '隐藏密钥' : '显示密钥'}
            >
              {showSecrets ? '🙈 隐藏' : '👁 显示'}
            </button>
            <button className="text-muted hover:text-content" onClick={() => setKeyOpen(false)} aria-label="关闭">
              ✕
            </button>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            <span className="font-medium text-content">① 卫星影像</span> · 已改为服务端代理：天地图 tk 只存放在服务器环境变量，浏览器请求本站
            <code className="mx-1 rounded bg-secondary px-1"> /api/map/tile </code>
            由服务端带密钥取瓦片。前端代码、网络请求、localStorage 都不会出现密钥，换设备打开也无需重新填写。
            <a className="text-accent underline" href={APPLY_URL} target="_blank" rel="noreferrer">
              密钥申请入口
            </a>
            （管理员用，个人开发者免费）。
            <br />
            <span className="font-medium text-content">Google 高清</span>使用 google.com/maps 同源瓦片（最高 20 级），
            经本站 <code className="rounded bg-secondary px-1">/api/map/google-tile</code> 代理；中国及周边瓦片只走天地图。
            仅供个人预览/学习，正式对外商用请改用获授权的 Google Maps Platform API 或天地图/EOX。
            <br />
            <span className="font-medium text-content">近期卫星</span>使用 EOX Sentinel-2 cloudless 年度镶嵌（10m，2023–2025），
            经本站 <code className="rounded bg-secondary px-1">/api/map/recent-tile</code> 代理；中国及周边瓦片只走天地图。
            该数据为 CC BY-NC-SA 4.0 非商业授权，上线商用前请另行评估合规与授权。
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-line bg-secondary/50 px-3 py-2">
            <span className="text-[11px] text-faint">
              {proxyConfigured === null ? '正在检查服务端配置…' : proxyConfigured ? '服务端已配置 TIANDITU_TK ✓' : '服务端未配置 TIANDITU_TK'}
            </span>
            <button className="btn btn-sm" onClick={checkProxyStatus}>
              ↻ 刷新
            </button>
          </div>
          {proxyConfigured === false && (
            <p className="mt-2 text-[11px] leading-relaxed text-danger">
              管理员需在服务器设置 <code className="rounded bg-secondary px-1">TIANDITU_TK=你的32位tk</code>（Docker 部署写进 .env 并重启容器），保存后无需刷新页面，点上方「↻ 刷新」即可。
            </p>
          )}

          <div className="my-3 border-t border-line" />
          <p className="text-[11px] leading-relaxed text-muted">
            <span className="font-medium text-content">② 实景 3D / 建筑白模</span> · 同一个免费的 Cesium ion token 同时驱动两种效果：
            <br />
            「🌐 实景3D」= Google 带真实照片贴图的房屋与岛屿网格（看小岛村庄最精细）；
            <br />
            「🏢 3D建筑」= OSM 全球建筑白模（有立体体块但非照片贴图；国内没有 Google 实景 3D，地面视角会自动用它）。
            <br />
            「🧊 三维探索」= 飞到实景 3D 覆盖街区并落到地面第一人称平视；「🚶 地面视角」= 站在地表（1.7 米人眼高度）看 3D 建筑，不是俯视放大地图。
            <a className="text-accent underline" href={ION_APPLY_URL} target="_blank" rel="noreferrer">
              前往注册
            </a>
            （注册后复制 Access Token 粘贴到下方；若提示 INVALID_TOKEN，请到 ion 后台重新生成一个 token）。
          </p>
          <input
            className="input mt-2 w-full"
            type={showSecrets ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder="粘贴你的 Cesium ion Access Token"
            value={ionDraft}
            onChange={(e) => setIonDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveIon()}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-faint">{ionToken ? '已配置 ✓' : '未配置 · 无法加载实景 3D'}</span>
            <button className="btn btn-sm btn-primary" onClick={saveIon}>
              保存
            </button>
          </div>

          <div className="my-3 border-t border-line" />
          <p className="text-[11px] leading-relaxed text-muted">
            <span className="font-medium text-content">③ 百度全景街景</span> · 国内真正「贴地且清晰」的真实照片，覆盖城市道路：
            <br />
            点顶部「📷 街景」即可在当前位置打开 360° 全景。需在百度控制台创建「浏览器端」应用拿到 AK，并开通「全景图」高级服务。
            <a className="text-accent underline" href={BAIDU_APPLY_URL} target="_blank" rel="noreferrer">
              前往申请
            </a>
            （上线前把 Referer 白名单改成你的域名）。
          </p>
          <input
            className="input mt-2 w-full"
            type={showSecrets ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder="Please apply for your own key at Baidu Maps Open Platform and replace this placeholder"
            value={baiduDraft}
            onChange={(e) => setBaiduDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveBaidu()}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-faint">{baiduAk ? '已配置 ✓' : '未配置 · 无法打开街景'}</span>
            <button className="btn btn-sm btn-primary" onClick={saveBaidu}>
              保存
            </button>
          </div>
          <div className="my-3 border-t border-line" />
          <p className="text-[11px] leading-relaxed text-muted">
            <span className="font-medium text-content">④ 点一下看高清街景（境外）</span> · 点顶部「🟦 点入街景」后，
            地球会画出 Google Maps 那样的<span className="text-content">蓝色街景覆盖线</span>；点击蓝点或地球任意位置即进入全屏高清 360° 街景，
            拖动环视、滚轮缩放、点击路面 ▲ 箭头或「↑ 沿路前进」沿道路走动，「↩ 原路返回」回退，Esc 退出。
            「🖼 周围图片」里也能点「⛶ 全屏高清」直接进入。全景照片由
            <code className="mx-1 rounded bg-secondary px-1"> /api/map/streetview/pano </code>与
            <code className="rounded bg-secondary px-1"> /api/map/streetview-photo?mode=pano&quality=hd </code>服务端代理拼接成约 4K 全景；
            <code className="mx-1 rounded bg-secondary px-1"> /api/map/streetview/coverage </code>提供蓝色覆盖线数据。中国及周边统一走天地图 / 百度全景。
          </p>
          <p className="mt-3 border-t border-line pt-2 text-[10px] leading-relaxed text-faint">
            天地图 tk 只存服务器环境变量，前端完全不接触；服务端若配置了 CESIUM_ION_TOKEN，本地预览会自动填入 ion token（仍以掩码显示，不写入代码或 localStorage），也可在下方手动覆盖。百度 AK 只存在你当前浏览器（localStorage）。ion token 属于浏览器公开凭证，请在 ion 后台用 Allowed URLs 限定域名；请勿在公共电脑使用。
          </p>
        </div>
      )}

      {/* 服务端未配置密钥提示 */}
      {proxyConfigured === false && !loading && !error && (
        <div className="pointer-events-none absolute bottom-24 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface/90 px-3 py-2 text-center text-[11px] text-muted shadow-lg backdrop-blur">
          服务端尚未配置 <span className="text-accent">TIANDITU_TK</span>，卫星影像暂不可用；管理员设置后点「⚙ 密钥」里的「↻ 刷新」
        </div>
      )}

      {/* 周围实景照片：Google 街景 360° 环视 + 附近点位图库 */}
      {aroundOpen && (
        <div className="absolute right-3 top-16 bottom-16 z-30 flex w-[min(30rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <span className="text-xs font-semibold text-content">🖼 周围实景照片 · Google 街景</span>
            <button className="btn btn-sm" onClick={openImmersiveFromAround} title="全屏打开当前全景的高清 4K 街景，可沿道路前进">
              ⛶ 全屏高清
            </button>
            <a
              className="btn btn-sm ml-auto"
              href={
                aroundData?.center
                  ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${aroundData.center.lat},${aroundData.center.lng}&heading=${Math.round(aroundHeading)}`
                  : 'https://www.google.com/maps/'
              }
              target="_blank"
              rel="noreferrer"
              title="在新标签打开 Google Maps 完整 360° 街景"
            >
              ↗ Google 原版
            </a>
            <button className="btn btn-sm" onClick={() => setAroundOpen(false)} aria-label="关闭">
              ✕
            </button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {aroundLoading ? (
              <div className="py-16 text-center text-xs text-muted">⏳ 正在查找附近街景全景与照片…</div>
            ) : !aroundData?.ok || !aroundPano ? (
              <div className="py-12 text-center text-xs text-muted">
                {aroundData?.message || '该位置暂无周围实景照片'}
                <div className="mt-3 text-[11px] text-faint">可先用「🏠 村庄级」或点击地球拉近到城镇/道路，再点「🖼 周围图片」</div>
              </div>
            ) : (
              <>
                <p className="text-[11px] leading-relaxed text-muted">
                  {aroundData.nearest?.address && <span className="text-content">{aroundData.nearest.address} · </span>}
                  {aroundData.nearest?.date && <span>拍摄于 {aroundData.nearest.date} · </span>}
                  <span>© Google · 中国及周边按合规要求使用天地图 / 百度街景</span>
                </p>
                <div className="h-56 overflow-hidden rounded-lg border border-line">
                  <PanoViewer panoid={aroundPano.id} initialYaw={aroundPano.yaw} yawResetKey={aroundPano.seq ?? 0} />
                </div>
                <div className="flex items-center gap-1 text-[10px] text-faint">
                  <span className="mr-1">环视方向：</span>
                  {([['正前', 0], ['右侧', 90], ['后方', 180], ['左侧', 270]] as const).map(([label, offset]) => (
                    <button
                      key={label}
                      className="rounded border border-line bg-card px-2 py-0.5 text-content hover:border-accent hover:text-accent"
                      onClick={() => setAroundPano((prev) => prev ? { id: prev.id, yaw: aroundHeading + offset, seq: (prev.seq ?? 0) + 1 } : prev)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="border-t border-line pt-2">
                  <p className="mb-2 text-[11px] font-medium text-content">
                    附近点位（{aroundData.points?.length ?? 0} 处 · 点击切换查看周围图片）
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {aroundData.points?.map((pt) => (
                      <button
                        key={pt.id}
                        className={`overflow-hidden rounded-lg border text-left transition-colors ${pt.id === aroundPano.id ? 'border-accent' : 'border-line hover:border-accent'}`}
                        onClick={() => setAroundPano({ id: pt.id, yaw: pt.bearing })}
                        title={`距当前中心 ${pt.dist} 米，点击看该点 360° 街景`}
                      >
                        <img
                          className="h-24 w-full object-cover"
                          src={`/api/map/streetview-photo?panoid=${encodeURIComponent(pt.id)}&yaw=${pt.bearing}&w=320&h=200&fov=90`}
                          alt={`距中心 ${pt.dist} 米的街景照片`}
                          loading="lazy"
                        />
                        <div className="flex items-center justify-between px-1.5 py-1 text-[10px] text-muted">
                          <span>距中心 {pt.dist} m</span>
                          {pt.date && <span className="text-faint">{pt.date}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 全屏高清 Google 街景：点击地球/蓝点直接进入，可沿道路点击箭头前进 */}
      {immersive && (
        <div className="absolute inset-0 z-50 flex flex-col bg-black text-white">
          <div className="flex items-center gap-2 border-b border-white/15 bg-black/85 px-3 py-2">
            <span className="shrink-0 text-xs font-semibold">📍 高清街景 · Google Street View</span>
            {svPano?.address && <span className="hidden truncate text-[11px] text-white/70 lg:inline">{svPano.address}</span>}
            {svPano?.date && <span className="shrink-0 text-[10px] text-white/50">拍摄于 {svPano.date}</span>}
            <span className="ml-auto shrink-0 text-[10px] text-white/50">© Google</span>
            <a
              className="btn btn-sm shrink-0"
              href={
                svPano
                  ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${svPano.lat},${svPano.lng}&heading=${Math.round(svYawRef.current)}`
                  : 'https://www.google.com/maps/'
              }
              target="_blank"
              rel="noreferrer"
              title="新标签打开 Google Maps 原版街景"
            >
              ↗ 原版
            </a>
            <button className="btn btn-sm btn-primary shrink-0" onClick={closeImmersive}>✕ 退出街景</button>
          </div>
          <div className="relative min-h-0 flex-1">
            {svPano ? (
              <PanoViewer
                panoid={svPano.id}
                initialYaw={svYaw}
                yawResetKey={svYawSeq}
                quality="hd"
                links={svPano.links}
                onNavigate={navigatePano}
                onYawChange={(y) => { svYawRef.current = y; }}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-xs text-white/75">
                <span>
                  {svPanoLoading
                    ? '⏳ 正在拼接高清 360° 街景全景（约 4K，首次加载稍慢）…'
                    : '该位置附近暂无 Google 街景覆盖，可返回地球点蓝色覆盖点或城市道路再试'}
                </span>
                <button className="rounded border border-white/40 px-3 py-1.5 hover:bg-white/10" onClick={closeImmersive}>
                  ✕ 返回地球
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-white/15 bg-black/85 px-3 py-2 text-[11px]">
            <button className="rounded border border-white/25 px-2 py-1 hover:bg-white/10" onClick={() => navigateByYaw(false)} disabled={!svPano}>
              ↑ 沿路前进
            </button>
            <button className="rounded border border-white/25 px-2 py-1 hover:bg-white/10" onClick={goBackPano} disabled={!svPano}>
              ↩ 原路返回
            </button>
            <span className="mx-1 text-white/40">环视</span>
            {([['正前', 0], ['右侧', 90], ['后方', 180], ['左侧', 270]] as const).map(([label, offset]) => (
              <button
                key={label}
                className="rounded border border-white/25 px-2 py-1 hover:bg-white/10"
                onClick={() => {
                  if (!svPano) return;
                  setSvYaw(svPano.heading + offset);
                  setSvYawSeq((s) => s + 1);
                }}
                disabled={!svPano}
              >
                {label}
              </button>
            ))}
            <span className="ml-auto hidden text-[10px] text-white/50 md:inline">
              拖动或方向键/WASD 环视 360° · 滚轮缩放 · 点击路面 ▲ 箭头或 PageUp/PageDown 前后 · Esc 退出
            </span>
          </div>
        </div>
      )}

      {/* Google Maps 原版嵌入视图（境外）：与 google.com/maps 完全一致的 3D / 街景 / 实景清晰度 */}
      {gmapsUrl && (
        <div className="absolute inset-0 z-40 flex flex-col bg-surface">
          <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
            <span className="text-xs font-semibold text-content">🗺 Google Maps 原版 · 同步当前位置</span>
            <span className="hidden text-[10px] text-faint sm:inline">（需浏览器可访问 Google，如已开启代理）</span>
            <button
              className="btn btn-sm"
              onClick={() => setGmapsUrl(buildGoogleMapsUrl())}
              title="按当前 3D 地球视野中心重新同步"
            >
              ↻ 同步坐标
            </button>
            <a
              className="btn btn-sm"
              href={gmapsUrl.replace('&output=embed', '')}
              target="_blank"
              rel="noreferrer"
              title="在新标签打开 Google Maps（可用 3D / 街景）"
            >
              ↗ 新窗口
            </a>
            <button className="btn btn-sm btn-primary ml-auto" onClick={closeGoogleMaps}>
              ✕ 返回地球
            </button>
          </div>
          <iframe
            className="w-full flex-1 border-0"
            src={gmapsUrl}
            title="Google Maps"
            allowFullScreen
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      )}

      {/* 加载 / 错误态 */}
      {loading && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface/70 text-sm text-muted">
          正在加载 3D 地球引擎…
        </div>
      )}
      {error && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface/80 p-6 text-center text-sm text-danger">
          3D 地球加载失败：{error}
        </div>
      )}
      {groundMode && (
        <>
          <div className="pointer-events-none hidden sm:block absolute bottom-20 left-1/2 z-20 w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-accent/40 bg-surface/95 px-4 py-2 text-center text-[11px] text-content shadow-2xl backdrop-blur">
            🚶 第一人称 · 离地 {eyeHeight} 米（[ / ] 调高度，R 重新贴地）· WASD 移动 · 方向键/鼠标拖动 360° 环视 · Q/E 转向 · Shift 加速 · Esc 退出
          </div>
          <div className="sm:hidden absolute bottom-16 right-3 z-20 flex flex-col items-center gap-1 rounded-xl border border-line bg-surface/90 p-2 shadow-xl backdrop-blur">
            <span className="text-[10px] text-muted">离地 {eyeHeight}m</span>
            <button type="button" className="btn btn-sm w-9" onClick={() => stepGroundMove(1, 0)} aria-label="前进">▲</button>
            <div className="flex gap-1">
              <button type="button" className="btn btn-sm w-9" onClick={() => stepGroundMove(0, 0, -0.25)} aria-label="左转">↺</button>
              <button type="button" className="btn btn-sm w-9" onClick={() => stepGroundMove(-1, 0)} aria-label="后退">▼</button>
              <button type="button" className="btn btn-sm w-9" onClick={() => stepGroundMove(0, 0, 0.25)} aria-label="右转">↻</button>
            </div>
            <div className="flex gap-1 pt-0.5">
              <button type="button" className="btn btn-sm px-2 text-[11px]" onClick={() => adjustGroundHeight(-10)}>低</button>
              <button type="button" className="btn btn-sm px-2 text-[11px]" onClick={() => adjustGroundHeight(10)}>高</button>
              <button type="button" className="btn btn-sm btn-primary px-2 text-[11px]" onClick={exitGroundView}>退出</button>
            </div>
          </div>
        </>
      )}
      {toast && (
        <div className="pointer-events-none absolute bottom-24 left-1/2 z-30 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-accent/40 bg-surface/95 px-4 py-2.5 text-center text-xs text-content shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}

      {/* 国家快捷跳转 */}
      <div className="absolute inset-x-0 bottom-0 z-10 border-t border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-3 py-2.5">
          {QUICK_COUNTRIES.map((c) => (
            <button
              key={c.en}
              className="shrink-0 rounded-full border border-line bg-card px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent"
              onClick={() => selectCountry(c)}
            >
              {c.n}
            </button>
          ))}
        </div>
      </div>
      </main>
    </div>
  );
}
