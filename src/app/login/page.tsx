import { redirect } from 'next/navigation';

/**
 * 兼容旧入口：不再渲染独立的 /login 页面，直接回到首页并打开页内小登录框，
 * 避免出现两个几乎相同的页面及返回后登录态丢失。
 */
export default function LoginPage() {
  redirect('/?auth=login');
}
