import { afterEach, expect, it, vi } from 'vitest';
import { loginByCarrier } from './carrier-login-client';

vi.mock('aliyun_numberauthsdk_web', () => ({
  PhoneNumberServer: class {
    checkLoginAvailable({ success }: { success: (value: unknown) => void }) {
      success({ code: 600000 });
    }
    getLoginToken({ error }: { error: (value: unknown) => void }) {
      error({ code: 600015, content: 'private operator response' });
    }
    closeLoginPage() {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

it('surfaces an SDK authorization error and reports only its stage and code', async () => {
  const fetchMock = vi.fn(async (_path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    return Response.json(body.stage === 'prepare'
      ? { success: true, accessToken: 'access', jwtToken: 'jwt', challenge: 'challenge' }
      : { success: true });
  });
  vi.stubGlobal('fetch', fetchMock);
  const preview = vi.fn();

  await expect(loginByCarrier(preview, new AbortController().signal)).rejects.toThrow(/运营商.*600015/);
  expect(preview).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    { stage: 'prepare' },
    { stage: 'cancel', challenge: 'challenge', sdkStage: 'authorization', sdkCode: '600015' },
  ]);
});
