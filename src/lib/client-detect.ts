export function detectInstalledClient(input: {
  ua: string;
  hasTauri?: boolean;
  hasBridge?: boolean;
}): boolean {
  return Boolean(input.hasTauri || input.hasBridge || /LibreTV\/\d/i.test(input.ua || ''));
}

export function readInstalledClientFlags(): { hasTauri: boolean; hasBridge: boolean } {
  if (typeof window === 'undefined') return { hasTauri: false, hasBridge: false };
  const w = window as Window & {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    __LIBRETV_BRIDGE_V2__?: unknown;
    __LIBRETV_BRIDGE__?: unknown;
  };
  return {
    hasTauri: Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__),
    hasBridge: Boolean(w.__LIBRETV_BRIDGE_V2__ || w.__LIBRETV_BRIDGE__),
  };
}
