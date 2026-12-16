import { ScanConfirm } from './confirm';

export default async function ScanLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ ticket?: string }>;
}) {
  const { ticket } = await searchParams;
  return <ScanConfirm ticket={ticket ?? ''} />;
}
