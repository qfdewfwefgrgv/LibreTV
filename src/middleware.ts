import { NextResponse, type NextRequest } from 'next/server';

/**
 * Edge 层快速安全盾（在请求到达 Node.js 业务路由之前执行）：
 * 1. 立即拦截常见漏洞扫描路径（.env / .git / wp-login / phpmyadmin / cgi-bin / 路径穿越等），
 *    注意放行本站自建 CMS 采集路径 /api.php/provide/vod；
 * 2. 拦截常见压测/扫描器恶意 User-Agent（sqlmap / nikto / masscan / zgrab / nuclei / wrk 等）；
 * 3. 单 IP 极端突发洪泛熔断（10 秒超过 240 次动态请求直接 429，不打穿后端）。
 */

const SCANNER_PATH_RE =
  /(\/\.(env|git|svn|hg|htaccess|htpasswd|aws|ssh)|\/wp-(admin|login|content|includes)|\/xmlrpc\.php|\/phpmyadmin|\/pma\/|\/cgi-bin\/|\/vendor\/phpunit|\/actuator\/|\/solr\/|\/jmx-console|\/manager\/html|\.\.%2f|\.\.%5c|%2e%2e\/)/i;

const MALICIOUS_UA_RE =
  /(sqlmap|nikto|masscan|zgrab|nmap|acunetix|nuclei|dirbuster|gobuster|ffuf|hydra|havij|nessus|openvas|wpscan|\bwrk\b|\bsiege\b|apachebench)/i;

const EDGE_WINDOW_MS = 10_000;
const EDGE_BURST_MAX = 240;
const EDGE_MAX_KEYS = 4000;

const edgeCounters = new Map<string, { count: number; resetAt: number }>();

function extractEdgeIp(req: NextRequest): string {
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.replace(/^::ffff:/, '');
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff.replace(/^::ffff:/, '');
  return '';
}

export function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // 1) 静态构建资源直接跳过，零开销
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/cesium/') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt'
  ) {
    return NextResponse.next();
  }

  // 2) 扫描器 / 漏洞探测路径直接拒绝（保留 /api.php/provide/vod）
  if (pathname !== '/api.php/provide/vod' && SCANNER_PATH_RE.test(pathname)) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // 3) 恶意扫描 / 压测工具 UA 直接拒绝
  const ua = req.headers.get('user-agent') || '';
  if (ua && MALICIOUS_UA_RE.test(ua)) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // 4) Edge 层极端突发熔断（仅拦明显机器洪泛，绝不误伤正常看片与地图瓦片）
  const ip = extractEdgeIp(req);
  if (ip && ip !== '127.0.0.1' && ip !== '::1') {
    const now = Date.now();
    if (edgeCounters.size >= EDGE_MAX_KEYS) {
      for (const [k, v] of edgeCounters) {
        if (v.resetAt <= now) edgeCounters.delete(k);
      }
      if (edgeCounters.size >= EDGE_MAX_KEYS) edgeCounters.clear();
    }
    const cur = edgeCounters.get(ip);
    if (!cur || cur.resetAt <= now) {
      edgeCounters.set(ip, { count: 1, resetAt: now + EDGE_WINDOW_MS });
    } else {
      cur.count += 1;
      if (cur.count > EDGE_BURST_MAX) {
        const retryAfter = Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
        return NextResponse.json(
          { error: '请求频率异常，已触发边缘防洪拦截', blocked: true },
          {
            status: 429,
            headers: {
              'Retry-After': String(retryAfter),
              'Cache-Control': 'no-store',
            },
          }
        );
      }
    }
  }

  const res = NextResponse.next();
  // 防隐私泄露安全头：禁止向外站泄露来源页路径，禁用非必需硬件权限
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), payment=()');
  if (pathname.startsWith('/api/')) {
    res.headers.set('Referrer-Policy', 'no-referrer');
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|cesium/|icons/).*)'],
};
