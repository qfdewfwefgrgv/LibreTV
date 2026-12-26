import { describe, expect, it } from 'vitest';
import { buildCarrierOriginUrl } from './carrier-redirect';

describe('buildCarrierOriginUrl', () => {
  it('同域时返回 null，直接在当前页面发起本机号码一键登录', () => {
    expect(buildCarrierOriginUrl('https://dianying.online', 'https://dianying.online')).toBeNull();
  });

  it('跨子域或异域时跳转到主域首页带 auth=carrier 参数，而不是跳去 /login 空白页', () => {
    expect(buildCarrierOriginUrl('https://dianying.online', 'https://www.dianying.online')).toBe(
      'https://dianying.online/?auth=carrier'
    );
  });

  it('未配置或配置非法时返回 null', () => {
    expect(buildCarrierOriginUrl(undefined, 'https://www.dianying.online')).toBeNull();
    expect(buildCarrierOriginUrl('http://dianying.online', 'https://www.dianying.online')).toBeNull();
  });
});
