import { afterEach, describe, expect, it, vi } from 'vitest';
import { loginByCarrier } from './carrier-login-client';

let mockGetLoginToken: (opts: { success: (v: unknown) => void; error: (v: unknown) => void }) => void;

vi.mock('aliyun_numberauthsdk_web', () => ({
  PhoneNumberServer: class {
    checkLoginAvailable({ success }: { success: (value: unknown) => void }) {
      success({ code: 600000 });
    }
    getLoginToken(opts: { success: (v: unknown) => void; error: (v: unknown) => void }) {
      mockGetLoginToken(opts);
    }
    closeLoginPage() {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

describe('loginByCarrier', () => {
  it('surfaces an SDK authorization error and reports only its stage and code', async () => {
    mockGetLoginToken = ({ error }) => {
      error({
        code: 600011,
        requestId: 'dc4c267d-a963-434d-b79d-bcf51a90103e',
        content: [
          { vender: 'CM', code: '105002', accessToken: 'private operator response' },
          { vender: 'CU', result: '100001', resultCode: '101', msgId: 'private trace' },
          { vender: 'CT', result: '13900001234', msg: 'number must not be sent' },
        ],
      });
    };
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

  it('submits middle 4 digits in-place and resolves with guest user without cancel', async () => {
    mockGetLoginToken = ({ success }) => {
      success({ code: 600000, spToken: 'sp-token-ok' });
    };
    const fetchMock = vi.fn(async (_path: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.stage === 'prepare') {
        return Response.json({ success: true, accessToken: 'access', jwtToken: 'jwt', challenge: 'ch-1' });
      }
      if (body.stage === 'complete') {
        return Response.json({
          success: true,
          maskedPhone: '139****1234',
          prefix: '139',
          suffix: '1234',
          action: 'login',
        });
      }
      if (body.stage === 'confirm') {
        expect(body.middle4).toBe('4567');
        return Response.json({
          success: true,
          user: { sub: 'guest', username: '访客', role: 'guest' },
        });
      }
      return Response.json({ success: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    const user = await loginByCarrier(async (preview, verifyMiddle4) => {
      expect(preview).toEqual({ maskedPhone: '139****1234', prefix: '139', suffix: '1234', action: 'login' });
      return verifyMiddle4('4567');
    }, new AbortController().signal);

    expect(user).toEqual({ sub: 'guest', username: '访客', role: 'guest' });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([
      { stage: 'prepare' },
      { stage: 'complete', challenge: 'ch-1', spToken: 'sp-token-ok' },
      { stage: 'confirm', challenge: 'ch-1', middle4: '4567' },
    ]);
  });
});
