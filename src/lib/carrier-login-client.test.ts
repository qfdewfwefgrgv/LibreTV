import { afterEach, expect, it, vi } from 'vitest';
import { loginByCarrier } from './carrier-login-client';

vi.mock('aliyun_numberauthsdk_web', () => ({
  PhoneNumberServer: class {
    checkLoginAvailable({ success }: { success: (value: unknown) => void }) {
      success({ code: 600000 });
    }
    getLoginToken({ error }: { error: (value: unknown) => void }) {
      error({
        code: 600011,
        requestId: 'dc4c267d-a963-434d-b79d-bcf51a90103e',
        content: [
          { vender: 'CM', code: '105002', accessToken: 'private operator response' },
          { vender: 'CU', result: '100001', resultCode: '101', msgId: 'private trace' },
          { vender: 'CT', result: '13900001234', msg: 'number must not be sent' },
        ],
      });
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

  await expect(loginByCarrier(preview, new AbortController().signal)).rejects.toThrow(/运营商.*600011/);
  expect(preview).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
    { stage: 'prepare' },
    {
      stage: 'cancel',
      challenge: 'challenge',
      sdkStage: 'authorization',
      sdkCode: '600011',
      sdkCarrierCodes: ['CM:105002', 'CU:101', 'CU:100001'],
      sdkRequestId: 'dc4c267d-a963-434d-b79d-bcf51a90103e',
    },
  ]);
});
