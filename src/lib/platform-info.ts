import { isPasswordConfigured } from './auth';
import { getEnvImageMode } from './env-image-mode';
import { getEnvLiveSources } from './env-live-sources';
import { getEnvRecommendSource } from './env-recommend-source';
import { getEnvSources } from './env-sources';
import { getEnvSubscriptions } from './env-subscriptions';
import { isEmailConfigured, isSmsConfigured } from './otp';

/**
 * 管理员可见的平台参数。
 * 只给出是否已配置和公开设置，不返回密码、密钥或短信凭据。
 */

const startedAt = Date.now();

function configured(value: string | undefined): string {
  return value && value.trim() ? '已配置' : '未配置';
}

export function platformInfo() {
  const timeout = process.env.REQUEST_TIMEOUT?.trim();
  const retries = process.env.MAX_RETRIES?.trim();
  return {
    version: process.env.APP_VERSION || 'dev',
    startedAt,
    uptimeSec: Math.floor(process.uptime()),
    passwordConfigured: isPasswordConfigured(),
    proxySecret: configured(process.env.PROXY_SECRET),
    guestCode: process.env.GUEST_CODE?.trim() ? '已自定义' : '默认 libretv',
    debug: process.env.DEBUG === 'true',
    requestTimeout: timeout || '8000（默认）',
    maxRetries: retries || '1（默认）',
    cookieSecure: process.env.COOKIE_SECURE?.trim() || '按访问协议',
    email: isEmailConfigured(),
    sms: isSmsConfigured(),
    wechat: Boolean(process.env.WECHAT_APP_ID && process.env.WECHAT_APP_SECRET),
    qq: Boolean(process.env.QQ_APP_ID && process.env.QQ_APP_KEY),
    imageMode: getEnvImageMode() ?? '未设置',
    recommendSource: getEnvRecommendSource() ?? '未设置',
    liveAllowPrivate: process.env.LIVE_ALLOW_PRIVATE === '1',
    dataDir: process.env.DATA_DIR?.trim() ? '已指定' : '默认 data 目录',
    node: process.version,
    sources: getEnvSources().map((s) => s.name),
    liveSources: getEnvLiveSources().map((s) => s.name),
    subscriptions: getEnvSubscriptions().map((s, i) => s.name || `订阅 ${i + 1}`),
  };
}
