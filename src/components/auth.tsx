'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, onUnauthorized, STATUS_QUERY_KEY } from '@/lib/client-api';
import { applyEnvPresets } from '@/lib/subscription-sync';
import { buildCarrierOriginUrl } from '@/lib/carrier-redirect';
import { detectSaveEnvironment } from '@/lib/download-saver';
import { allowedScanTarget, decodeQrFromFile } from '@/lib/scan-qr';
import type { AuthStatusResponse, SessionUser } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useToast } from './toast';
import { useHideCornerActions } from './hide-corner';
import { useCarrierLogin } from './carrier-phone-confirmation';

/**
 * 认证上下文：
 * - 页面加载时查询 /api/status 判断会话有效性；
 * - 任何 API 返回 401/503 时全局打开登录框（客户端 API 层统一触发，不再散落检查）。
 */

type SetupRequired = boolean;

interface AuthContextValue {
  checked: boolean;
  verified: boolean;
  /** 服务器未设置 PASSWORD，需要管理员配置 */
  setupRequired: SetupRequired;
  /** 当前会话身份（访客 / 普通用户 / 管理员 / 开发者） */
  user: SessionUser | null;
  /** /api/status 返回的应用版本（构建时从 package.json 注入） */
  version: string | null;
  carrierAvailable: boolean;
  openLogin: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  checked: false,
  verified: false,
  setupRequired: false,
  user: null,
  version: null,
  carrierAvailable: false,
  openLogin: () => {},
  logout: async () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

const OPEN_LOGIN_EVENT = 'libretv:open-login';
const AUTH_CHANGED_EVENT = 'libretv:auth-changed';

function broadcastAuthState(verified: boolean, user: SessionUser | null) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: { verified, user } }));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState(false);
  const [verified, setVerified] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<AuthStatusResponse['authCapabilities']>();
  const [modalOpen, setModalOpen] = useState(false);
  const [preferCarrier, setPreferCarrier] = useState(false);
  const verifiedRef = useRef(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  verifiedRef.current = verified;

  const syncAuthState = useCallback(
    async (force = false): Promise<AuthStatusResponse | null> => {
      try {
        const s = force
          ? await api.status()
          : await queryClient.fetchQuery({ queryKey: STATUS_QUERY_KEY, queryFn: () => api.status() });
        if (force) {
          queryClient.setQueryData(STATUS_QUERY_KEY, s);
        }
        setVerified(s.verified);
        setSetupRequired(!s.passwordRequired);
        setVersion(s.version);
        setCapabilities(s.authCapabilities);
        setChecked(true);
        if (s.verified) {
          try {
            const r = await api.me();
            setUser(r.user);
            broadcastAuthState(r.verified, r.user);
          } catch {
            broadcastAuthState(true, null);
          }
        } else {
          setUser(null);
          broadcastAuthState(false, null);
        }
        return s;
      } catch {
        setChecked(true);
        return null;
      }
    },
    [queryClient]
  );

  // 与 Providers 共用同一 query key 与缓存，避免 /api/status 被请求两次
  useEffect(() => {
    let cancelled = false;
    void syncAuthState(false).then((s) => {
      if (cancelled || !s) return;
      // 处理 ?auth=carrier 或兼容旧入口 ?auth=login：清理地址栏并直接在当前页弹出小登录框（不再跳 /login）
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        const loginOk = url.searchParams.get('login') === 'ok';
        if (loginOk) {
          url.searchParams.delete('login');
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          if (s.verified) toast('登录成功', 'success');
          else toast('登录没有完成，请再试一次', 'error');
        }
        const authIntent = url.searchParams.get('auth');
        if (authIntent === 'carrier' || authIntent === 'login') {
          url.searchParams.delete('auth');
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          if (!s.verified) {
            if (authIntent === 'carrier') setPreferCarrier(true);
            setModalOpen(true);
          } else if (authIntent === 'carrier') {
            api
              .me()
              .then((r) => {
                if (cancelled) return;
                if (r.user?.role === 'admin' || r.user?.role === 'developer') {
                  toast('当前已登录管理员账号，如需普通用户本机号码登录请先退出', 'info');
                }
              })
              .catch(() => {});
          }
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [syncAuthState, toast]);

  // 浏览器后退（bfcache 恢复）或重新切回前台时重检会话，避免「登录成功后返回仍显示未登录」
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || !verifiedRef.current) {
        void syncAuthState(true);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !verifiedRef.current) {
        void syncAuthState(true);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncAuthState]);

  useEffect(
    () =>
      onUnauthorized((event) => {
        const setup = (event as CustomEvent).detail === 'setup';
        setSetupRequired(setup);
        setVerified(false);
        setUser(null);
        broadcastAuthState(false, null);
        setModalOpen(true);
      }),
    []
  );

  const openLogin = useCallback(() => setModalOpen(true), []);

  // 供页内脚本（ui-enhance.js / game-fullnav.js）直接拉起当前页小登录框，不再整页跳转 /login
  useEffect(() => {
    const win = window as Window & { __ltrvOpenLogin?: () => void };
    win.__ltrvOpenLogin = openLogin;
    const onOpenLogin = () => setModalOpen(true);
    window.addEventListener(OPEN_LOGIN_EVENT, onOpenLogin);
    return () => {
      window.removeEventListener(OPEN_LOGIN_EVENT, onOpenLogin);
      if (win.__ltrvOpenLogin === openLogin) delete win.__ltrvOpenLogin;
    };
  }, [openLogin]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setVerified(false);
      setUser(null);
      queryClient.setQueryData<AuthStatusResponse | undefined>(STATUS_QUERY_KEY, (prev) =>
        prev ? { ...prev, verified: false } : prev
      );
      broadcastAuthState(false, null);
      toast('已退出登录', 'info');
    }
  }, [queryClient, toast]);

  const handleLoginSuccess = useCallback(
    async (identity: SessionUser | null) => {
      setVerified(true);
      setUser(identity);
      setSetupRequired(false);
      setModalOpen(false);
      queryClient.setQueryData<AuthStatusResponse | undefined>(STATUS_QUERY_KEY, (prev) =>
        prev ? { ...prev, verified: true } : prev
      );
      broadcastAuthState(true, identity);
      // 登录前以 401 失败的查询（如豆瓣推荐）需要重新拉取
      queryClient.invalidateQueries();
      toast('验证成功', 'success');
      // 预置订阅（DEFAULT_SUBSCRIPTIONS）的首屏同步发生在登录之前，会 401 静默失败，
      // 这里用缓存中的 /api/status 补跑一次（缓存缺失时回落为一次请求）
      try {
        const cached = queryClient.getQueryData<AuthStatusResponse>(STATUS_QUERY_KEY);
        const status =
          cached ??
          (await queryClient.fetchQuery<AuthStatusResponse>({
            queryKey: STATUS_QUERY_KEY,
            queryFn: () => api.status(),
            staleTime: 0,
          }));
        if (status) await applyEnvPresets(status);
      } catch {
        // 补拉预置数据失败不影响登录后的正常使用
      }
    },
    [toast, queryClient]
  );

  const carrierOrigin = capabilities?.carrierOrigin;
  const carrierLoginUrl =
    typeof window !== 'undefined' ? buildCarrierOriginUrl(carrierOrigin, window.location.origin) : null;
  const isPrivilegedUser = user?.role === 'admin' || user?.role === 'developer';
  const carrierAvailable = capabilities?.carrier === true && !carrierLoginUrl && !isPrivilegedUser;

  return (
    <AuthContext.Provider value={{ checked, verified, setupRequired, user, version, carrierAvailable, openLogin, logout }}>
      {children}
      {modalOpen && (
        <LoginModal
          setupRequired={setupRequired}
          capabilities={capabilities}
          carrierLoginUrl={carrierLoginUrl}
          preferCarrier={preferCarrier}
          onSuccess={(identity) => {
            setPreferCarrier(false);
            void handleLoginSuccess(identity);
          }}
          onClose={() => {
            setPreferCarrier(false);
            setModalOpen(false);
          }}
        />
      )}
    </AuthContext.Provider>
  );
}

type LoginTab = 'code' | 'password' | 'register' | 'guest';
type ContactChannel = 'email' | 'sms';

const TABS: { key: LoginTab; label: string }[] = [
  { key: 'guest', label: '访客' },
  { key: 'code', label: '验证码' },
  { key: 'password', label: '密码' },
  { key: 'register', label: '注册' },
];

function LoginModal({
  setupRequired,
  capabilities,
  carrierLoginUrl,
  preferCarrier,
  onSuccess,
  onClose,
}: {
  setupRequired: boolean;
  capabilities?: AuthStatusResponse['authCapabilities'];
  carrierLoginUrl: string | null;
  preferCarrier?: boolean;
  onSuccess: (user: SessionUser | null) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [tab, setTab] = useState<LoginTab>('guest');
  const {
    start: startCarrierLogin,
    cancel: cancelCarrierLogin,
    sdkDialogOpen,
  } = useCarrierLogin();
  const closeLogin = useCallback(() => {
    cancelCarrierLogin();
    onClose();
  }, [cancelCarrierLogin, onClose]);
  const [channel, setChannel] = useState<ContactChannel>('email');
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [email, setEmail] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sendingChannel, setSendingChannel] = useState<ContactChannel | null>(null);
  const [countdowns, setCountdowns] = useState<Record<ContactChannel, number>>({ email: 0, sms: 0 });
  const sending = sendingChannel !== null;
  const countdown = countdowns[channel];
  /** 验证码已通过、但是新用户：先设密码，再把联系方式和密码写入数据库 */
  const [pendingSetup, setPendingSetup] = useState<{ token: string; channel: ContactChannel; target: string } | null>(
    null
  );
  /** 管理员账号登录，成功后才能看最近访客和平台参数 */
  const [adminMode, setAdminMode] = useState(false);
  /** 站内扫码：电脑出示二维码，手机确认后轮询到同一账号 */
  const [scan, setScan] = useState<{
    provider: 'wechat' | 'qq';
    ticket: string;
    pollSecret: string;
    image: string;
    url: string;
  } | null>(null);
  /** 验证码发送后是否处于「开发模式」（未配置真实通道，验证码已打印到服务端日志） */
  const [devMode, setDevMode] = useState(false);
  /** 短信通道报错后，给出「改用邮箱验证码」的快捷入口 */
  const [smsBlocked, setSmsBlocked] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useHideCornerActions(true);

  const reloadCaptcha = useCallback(async () => {
    try {
      const c = await api.captcha();
      setCaptchaId(c.id);
      setCaptchaImage(c.image);
      setCaptchaInput('');
    } catch {
      setCaptchaImage('');
    }
  }, []);

  useEffect(() => {
    reloadCaptcha();
  }, [reloadCaptcha]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [tab, channel, pendingSetup, adminMode]);

  useEffect(() => {
    if (!scan) return;
    let stop = false;
    const timer = setInterval(() => {
      void api
        .pollScan(scan.ticket, scan.pollSecret)
        .then((r) => {
          if (stop) return;
          if (r.status === 'confirmed') {
            stop = true;
            onSuccess(r.user ?? null);
          } else if (r.status === 'expired') {
            stop = true;
            setScan(null);
            setError('二维码已过期，请重新打开扫码登录');
          }
        })
        .catch(() => {
          // 轮询失败时下一拍再试，不打断二维码
        });
    }, 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [scan, onSuccess]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLogin();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [closeLogin]);

  // 发送验证码倒计时：邮箱与手机号各自独立计时，互不影响
  useEffect(() => {
    if (countdowns.email <= 0 && countdowns.sms <= 0) return;
    const timer = setTimeout(() => {
      setCountdowns((prev) => ({
        email: Math.max(0, prev.email - 1),
        sms: Math.max(0, prev.sms - 1),
      }));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdowns]);

  const captchaMissing = () => {
    if (!captchaInput.trim()) {
      setError('请输入右侧图片验证码');
      return true;
    }
    if (!captchaId) {
      setError('验证码已失效，请点击图片刷新');
      return true;
    }
    return false;
  };

  const sendCode = async () => {
    const ch = channel;
    const to = target.trim();
    if (sending || countdowns[ch] > 0) return;
    setError('');
    // 获取手机/邮箱验证码只看联系方式。图片验证码留到点击登录时再和另外两项一起校验，
    // 否则这里会把一次性图片验证码提前消耗掉。
    if (!to) {
      setError(ch === 'email' ? '请输入邮箱地址' : '请输入手机号');
      return;
    }
    setSendingChannel(ch);
    try {
      const r = await api.sendCode(ch, to);
      setDevMode(Boolean(r.devMode));
      setSmsBlocked(false);
      if (r.devMode) {
        toast(`验证码已生成，请查看服务端终端日志输出`, 'info');
      } else if (r.viaEmail) {
        toast(r.note ? `${r.note}（${r.viaEmail}）` : `验证码已发送至 ${r.viaEmail}，5 分钟内有效`, 'info');
      } else {
        toast(`验证码已发送至 ${to}，5 分钟内有效`, 'success');
      }
      setCountdowns((prev) => ({ ...prev, [ch]: 60 }));
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败');
      setSmsBlocked(ch === 'sms');
    } finally {
      setSendingChannel(null);
    }
  };

  const submit = async () => {
    if (loading) return;
    setError('');

    if (adminMode) {
      if (!username.trim()) return setError('请输入管理员账号');
      if (!password) return setError('请输入密码');
      if (captchaMissing()) return;
      setLoading(true);
      try {
        const r = await api.loginAdmin(username.trim(), password, captchaId, captchaInput);
        onSuccess(r.user ?? null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '登录失败';
        setError(msg);
        setPassword('');
        reloadCaptcha();
      } finally {
        setLoading(false);
      }
      return;
    }

    if (pendingSetup) {
      if (password.length < 6) return setError('密码至少 6 位');
      if (password !== confirm) return setError('两次输入的密码不一致');
      setLoading(true);
      try {
        const r = await api.completeCodeSignup(pendingSetup.token, password, confirm);
        onSuccess(r.user ?? null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '注册失败';
        setError(msg);
        if (msg.includes('过期') || msg.includes('重新获取')) setPendingSetup(null);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (tab === 'code') {
      if (!target.trim()) return setError(channel === 'email' ? '请输入邮箱地址' : '请输入手机号');
      if (!/^\d{6}$/.test(code.trim())) return setError('请输入 6 位数字验证码');
      if (captchaMissing()) return;
    } else if (tab !== 'guest' && captchaMissing()) {
      // 密码登录和注册没有「发送验证码」这一步，点提交时才要求图片验证码
      return;
    }
    if (tab === 'password' && !username.trim()) return setError('请输入用户名、邮箱或手机号');
    if (tab === 'register' && !username.trim()) return setError('请输入用户名');
    if ((tab === 'password' || tab === 'register' || tab === 'guest') && !password) {
      return setError('请输入密码');
    }
    if (tab === 'register' && password !== confirm) return setError('两次输入的密码不一致');

    setLoading(true);
    try {
      if (tab === 'code') {
        const r = await api.loginByCode(channel, target.trim(), code.trim(), captchaId, captchaInput);
        if (r.needsPassword) {
          if (!r.setupToken) {
            setError('请设置登录密码');
            return;
          }
          setPendingSetup({ token: r.setupToken, channel, target: target.trim() });
          setPassword('');
          setConfirm('');
          setError('');
          return;
        }
        onSuccess(r.user ?? null);
        return;
      }
      if (tab === 'guest') {
        const r = await api.login(password);
        onSuccess(r.user ?? { sub: 'guest', username: '访客', role: 'guest' });
        return;
      }
      if (tab === 'password') {
        const r = await api.loginAccount(username.trim(), password, captchaId, captchaInput);
        onSuccess(r.user ?? null);
        return;
      }
      const r = await api.register(
        username.trim(),
        password,
        captchaId,
        captchaInput,
        email.trim() ? { email: email.trim() } : undefined
      );
      onSuccess(r.user ?? null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '操作失败';
      setError(msg === '需要登录' ? '密码错误' : msg);
      setPassword('');
      setConfirm('');
      setCode('');
      reloadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  const showCarrierLogin = capabilities?.carrier === true &&
    typeof navigator !== 'undefined' &&
    (detectSaveEnvironment() === 'app' || /Android|iPhone|iPad|Mobile|HarmonyOS|OpenHarmony/i.test(navigator.userAgent));

  const carrierLogin = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const identity = await startCarrierLogin();
      if (identity) onSuccess(identity);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '本机号码授权失败';
      const isAccountPolicyError = /管理员|已绑定其他账号|请先退出当前账号|无法绑定此次授权/.test(msg);
      if (isAccountPolicyError) {
        setError(msg);
      } else {
        setTab('code');
        setChannel('sms');
        setError(`${msg}（若当前连接 Wi-Fi，可关闭 Wi-Fi 改用流量重试，或直接用短信验证码登录）`);
      }
    } finally {
      setLoading(false);
    }
  };

  const startProvider = async (provider: 'wechat' | 'qq', mode: 'direct' | 'qr') => {
    if (mode === 'qr') {
      if (provider === 'qq' && !capabilities?.qq) {
        setError('还不能跳转 QQ 授权：服务器没有配置 QQ_APP_ID 和 QQ_APP_KEY。未授权不会直接登录。');
        return;
      }
      setError('');
      setLoading(true);
      try {
        const r = await api.createScan(provider);
        setAdminMode(false);
        setPendingSetup(null);
        setScan({ provider, ticket: r.ticket, pollSecret: r.pollSecret, image: r.image, url: r.url });
      } catch (err) {
        setError(err instanceof Error ? err.message : '二维码生成失败');
      } finally {
        setLoading(false);
      }
      return;
    }
    const official = provider === 'wechat' ? capabilities?.wechat : capabilities?.qq;
    if (!official) {
      setError(
        provider === 'wechat'
          ? '还不能跳转微信授权：服务器没有配置 WECHAT_APP_ID 和 WECHAT_APP_SECRET。未授权不会直接登录。'
          : '还不能跳转 QQ 授权：服务器没有配置 QQ_APP_ID 和 QQ_APP_KEY。未授权不会直接登录。'
      );
      return;
    }
    window.location.assign(`/api/auth/oauth/${provider}`);
  };

  // 仅在阿里云运营商原生弹窗实际展示期间隐藏外层登录框与遮罩，既避免双层弹窗叠在一起，也不会在准备阶段提前消失
  const waitingSdkDialog = sdkDialogOpen;

  return (
    <div
      className={cn(
        'fixed inset-0 z-[95] flex items-center justify-center p-4 animate-fade-in transition-opacity',
        waitingSdkDialog ? 'opacity-0 pointer-events-none bg-transparent' : 'bg-black/45 backdrop-blur-[2px]'
      )}
      onClick={(e) => {
        if (!waitingSdkDialog && e.target === e.currentTarget) closeLogin();
      }}
    >
      <div
        className="w-full max-w-[352px] rounded-2xl border border-line bg-surface-raised p-4 sm:p-5 shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain"
        role="dialog"
        aria-modal="true"
        aria-label={setupRequired ? '需要配置密码' : '登录 / 注册'}
      >
        {setupRequired ? (
          <>
            <h2 className="text-base font-semibold text-content mb-2.5">需要配置密码</h2>
            <p className="text-xs text-muted leading-relaxed">
              为确保安全，必须设置 <code className="text-accent">PASSWORD</code> 环境变量才能使用本服务。
              请联系管理员在部署配置中添加该变量后重启服务。
            </p>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-semibold text-content">登录 / 注册</h2>
                <p className="text-[11px] text-muted mt-0.5">在本页直接完成本机授权或账号登录，不跳转页面</p>
              </div>
              <button
                className="p-1 rounded-full text-muted hover:text-content hover:bg-hover"
                onClick={closeLogin}
                aria-label="关闭"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {scan ? (
              <div className="text-center">
                <button
                  type="button"
                  className="text-xs text-muted hover:text-content"
                  onClick={() => setScan(null)}
                >
                  返回
                </button>
                <h3 className="text-sm font-medium text-content mt-2">
                  {scan.provider === 'wechat' ? '微信扫码登录' : 'QQ 扫码登录'}
                </h3>
                <p className="text-xs text-faint mt-1">
                  {scan.provider === 'qq'
                    ? '用 QQ 扫一扫，或截屏后发给自己/别人识别。确认后，出示二维码的这台设备会登录成功。'
                    : '用手机扫码，在打开的页面登录并点确认。这台电脑会登录成同一个账号。'}
                </p>
                <div className="mx-auto mt-4 w-fit rounded-lg bg-white p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={scan.image} alt="登录二维码" width={220} height={220} className="block h-[220px] w-[220px]" />
                </div>
                <p className="text-xs text-muted mt-3">等待扫码确认…</p>
                {scan.provider === 'qq' && (
                  <label className="btn-ghost mt-3 inline-flex cursor-pointer text-xs">
                    识别截屏二维码
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (!file) return;
                        void decodeQrFromFile(file)
                          .then((raw) => {
                            const next = allowedScanTarget(raw, window.location.origin);
                            if (!next) {
                              setError('没有识别到本站登录二维码，请换一张清晰的截屏再试');
                              return;
                            }
                            window.location.assign(next);
                          })
                          .catch(() => setError('这张图识别失败，请改用 QQ 扫一扫'));
                      }}
                    />
                  </label>
                )}
                <a
                  href={scan.url}
                  onClick={(e) => {
                    e.preventDefault();
                    window.location.assign(scan.url);
                  }}
                  className="mt-2 inline-block text-xs text-accent hover:underline"
                >
                  {scan.provider === 'qq' ? '在本机打开并跳到 QQ' : '在本机打开确认页'}
                </a>
                {error && <p role="alert" className="text-sm text-danger mt-3">{error}</p>}
              </div>
            ) : (
            <>
            {!adminMode && !pendingSetup && showCarrierLogin && (
              <div className="mb-3 space-y-1">
                {preferCarrier && !carrierLoginUrl && (
                  <p className="text-[11px] text-accent">已切至主域名，点击下方即可在本页完成本机授权登录</p>
                )}
                {carrierLoginUrl ? (
                  <button
                    type="button"
                    onClick={() => window.location.replace(carrierLoginUrl)}
                    className="btn-primary btn-sm w-full"
                  >
                    切到主域名进行本机授权登录
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void carrierLogin()}
                    disabled={loading}
                    className="btn-primary btn-sm w-full"
                  >
                    {loading ? '正在拉起本机授权…' : '本机授权登录'}
                  </button>
                )}
              </div>
            )}

            {adminMode ? (
              <div className="mb-3">
                <button
                  type="button"
                  className="text-xs text-muted hover:text-content"
                  onClick={() => {
                    setAdminMode(false);
                    setError('');
                    setPassword('');
                  }}
                >
                  ← 返回普通登录
                </button>
                <h3 className="text-sm font-medium text-content mt-1.5">管理员登录</h3>
                <p className="text-[11px] text-faint mt-0.5">
                  登录后可查看最近访客和平台参数。
                </p>
              </div>
            ) : (
            <div className="flex rounded-lg bg-chip p-0.5 mb-3">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setTab(t.key);
                    setError('');
                    setPendingSetup(null);
                    setAdminMode(false);
                  }}
                  className={cn(
                    'flex-1 rounded-md py-1 text-xs transition-colors',
                    tab === t.key ? 'bg-surface text-accent font-medium shadow-sm' : 'text-muted hover:text-content'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
              className="space-y-2.5"
            >
              {adminMode && (
                <>
                  <input
                    ref={inputRef}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="input w-full"
                    placeholder="管理员账号"
                    autoComplete="username"
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input w-full"
                    placeholder="管理员密码"
                    autoComplete="current-password"
                  />
                </>
              )}

              {!adminMode && tab === 'code' && pendingSetup && (
                <>
                  <p className="text-sm text-content">
                    {pendingSetup.channel === 'email' ? '该邮箱' : '该手机号'}还未注册，请设置登录密码。
                  </p>
                  <p className="text-xs text-faint break-all">
                    将保存 {pendingSetup.target} 和这个密码。已经注册过的账号，下次用验证码登录会直接进入。
                  </p>
                  <input
                    ref={inputRef}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input w-full"
                    placeholder="设置密码（至少 6 位）"
                    autoComplete="new-password"
                  />
                  <input
                    type="password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className="input w-full"
                    placeholder="确认密码"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="text-xs text-muted hover:text-content"
                    onClick={() => {
                      setPendingSetup(null);
                      setPassword('');
                      setConfirm('');
                      setError('');
                    }}
                  >
                    返回重新验证
                  </button>
                </>
              )}

              {!adminMode && tab === 'code' && !pendingSetup && (
                <>
                  <div className="flex rounded-lg bg-chip p-0.5">
                    {(['email', 'sms'] as ContactChannel[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setChannel(c);
                          setTarget('');
                          setError('');
                          setDevMode(false);
                          setSmsBlocked(false);
                          setPendingSetup(null);
                        }}
                        className={cn(
                          'flex-1 rounded-md py-1 text-xs transition-colors',
                          channel === c
                            ? 'bg-surface text-accent font-medium shadow-sm'
                            : 'text-muted hover:text-content'
                        )}
                      >
                        {c === 'email' ? '邮箱验证码' : '手机验证码'}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type={channel === 'email' ? 'email' : 'tel'}
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      className="input flex-1"
                      placeholder={channel === 'email' ? 'name@example.com' : '11 位手机号'}
                      autoComplete={channel === 'email' ? 'email' : 'tel'}
                    />
                    <button
                      type="button"
                      onClick={sendCode}
                      disabled={sending || countdown > 0}
                      className="btn-ghost btn-sm shrink-0 whitespace-nowrap min-w-[104px]"
                    >
                      {sendingChannel === channel ? '发送中…' : countdown > 0 ? `${countdown} 秒后重发` : '获取验证码'}
                    </button>
                  </div>
                  {smsBlocked && channel === 'sms' && (
                    <button
                      type="button"
                      onClick={() => {
                        setChannel('email');
                        setSmsBlocked(false);
                        setTarget('');
                        setError('');
                        setDevMode(false);
                      }}
                      className="self-start text-xs text-accent hover:underline"
                    >
                      短信通道不可用？改用邮箱验证码 →
                    </button>
                  )}
                  <input
                    ref={inputRef}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    className="input w-full tracking-[0.4em] text-center"
                    placeholder="6 位验证码"
                    autoComplete="one-time-code"
                  />
                  {!(channel === 'email' ? capabilities?.email : capabilities?.sms) && (
                    <p className="text-xs text-faint">
                      {channel === 'email'
                        ? '未配置邮件服务，验证码已打印到服务端终端日志（配置 SMTP_* 后自动改为真实发送）。'
                        : '未配置短信服务，验证码已打印到服务端终端日志（配置 ALIYUN_DYPNS_* 后自动改为真实发送）。'}
                    </p>
                  )}
                  {devMode && (
                    <p className="text-xs text-accent">
                      验证码已生成，请查看服务端终端输出的 [OTP] 日志，5 分钟内有效。
                    </p>
                  )}
                </>
              )}

              {!adminMode && (tab === 'password' || tab === 'register') && (
                <input
                  ref={inputRef}
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="input w-full"
                  placeholder={tab === 'password' ? '用户名 / 邮箱 / 手机号' : '用户名'}
                  autoComplete="username"
                />
              )}

              {!adminMode && tab === 'register' && (
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input w-full"
                  placeholder="邮箱（选填，用于找回账号）"
                  autoComplete="email"
                />
              )}

              {!adminMode && (tab === 'password' || tab === 'register') && (
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input w-full"
                  placeholder="密码"
                  autoComplete={tab === 'password' ? 'current-password' : 'new-password'}
                />
              )}
              {!adminMode && tab === 'register' && (
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="input w-full"
                  placeholder="确认密码"
                  autoComplete="new-password"
                />
              )}

              {!adminMode && tab === 'guest' && (
                <>
                  <input
                    ref={inputRef}
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input w-full"
                    placeholder="访客口令（默认 libretv）"
                    autoComplete="off"
                  />
                  <p className="text-xs text-faint">输入 libretv 即可进入，无需注册。</p>
                </>
              )}

              {/* 图形验证码：点登录/注册时才校验。新用户设密这一步已经验过，不再重复要。 */}
              {(adminMode || (tab !== 'guest' && !pendingSetup)) && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value)}
                  className="input flex-1 uppercase"
                  placeholder="图片验证码"
                  maxLength={4}
                  autoComplete="off"
                />
                {captchaImage ? (
                  <button
                    type="button"
                    onClick={reloadCaptcha}
                    title="点击刷新验证码"
                    className="shrink-0 rounded-md overflow-hidden ring-1 ring-line hover:ring-accent/50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={captchaImage} alt="验证码，点击刷新" width={120} height={44} className="block h-11 w-[120px]" />
                  </button>
                ) : (
                  <button type="button" onClick={reloadCaptcha} className="btn-ghost btn-sm shrink-0">
                    获取验证码图片
                  </button>
                )}
              </div>
              )}

              {error && <p role="alert" className="text-sm text-danger">{error}</p>}

              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading
                  ? '处理中…'
                  : adminMode
                    ? '管理员登录'
                    : pendingSetup
                      ? '完成注册并登录'
                      : tab === 'register'
                        ? '注册并登录'
                        : '登录'}
              </button>
            </form>

            {!adminMode && (capabilities?.wechat === true || capabilities?.qq !== false) && (
            <>
            <div className="flex items-center gap-2 my-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[11px] text-faint">其他方式</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {capabilities?.wechat === true && (
                  <button type="button" onClick={() => startProvider('wechat', 'direct')} disabled={loading} className="btn-ghost w-full">
                    微信授权登录
                  </button>
                )}
                {capabilities?.qq !== false && (
                  <button type="button" onClick={() => startProvider('qq', 'direct')} disabled={loading} className="btn-ghost w-full">
                    QQ 授权登录
                  </button>
                )}
                {capabilities?.wechat === true && (
                  <button type="button" onClick={() => startProvider('wechat', 'qr')} disabled={loading} className="btn-ghost w-full">
                    微信扫码登录
                  </button>
                )}
                {capabilities?.qq !== false && (
                  <button type="button" onClick={() => startProvider('qq', 'qr')} disabled={loading} className="btn-ghost w-full">
                    QQ 扫码登录
                  </button>
                )}
              </div>
              {capabilities?.qq !== false && (
                <p className="text-[11px] leading-relaxed text-faint">
                  QQ 扫码会显示可截屏的二维码。用 QQ 扫一扫或识别截屏后，会跳到 QQ 并用已登录账号确认。没有完成授权不会登录成功。
                </p>
              )}
            </div>
            </>
            )}

            <div className="mt-3 flex items-center justify-between gap-2">
              {!adminMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setAdminMode(true);
                    setPendingSetup(null);
                    setError('');
                    setPassword('');
                    setUsername('');
                  }}
                  className="text-[11px] text-faint hover:text-content transition-colors"
                >
                  管理员登录
                </button>
              ) : (
                <span />
              )}
              <span className="text-[11px] text-faint">登录即表示同意仅用于本站访问</span>
            </div>
            </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
