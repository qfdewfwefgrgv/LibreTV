import { QqScanLanding } from './landing';

export default async function QqScanPage({
  searchParams,
}: {
  searchParams: Promise<{ ticket?: string; ok?: string }>;
}) {
  const { ticket, ok } = await searchParams;
  return <QqScanLanding ticket={ticket ?? ''} done={ok === '1'} />;
}
