const CARRIER_CODE = /^(CM|CU|CT):-?\d{1,8}$/;
const REQUEST_ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const MAX_CODES = 9;

export function safeCarrierCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.slice(0, MAX_CODES).filter(
    (code): code is string => typeof code === 'string' && CARRIER_CODE.test(code),
  )));
}

export function safeCarrierRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && REQUEST_ID.test(value) ? value : undefined;
}

export function getSdkDiagnostics(result: unknown) {
  if (!result || typeof result !== 'object') return {};
  const response = result as { requestId?: unknown; content?: unknown; vender?: unknown };
  const entries = Array.isArray(response.content)
    ? response.content.slice(0, 3)
    : [{ ...(response.content && typeof response.content === 'object' ? response.content : {}), vender: response.vender }];
  const codes = entries.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== 'object') return [];
    const { vender, code, resultCode, result } = entry as Record<string, unknown>;
    if (vender !== 'CM' && vender !== 'CU' && vender !== 'CT') return [];
    return [resultCode, code, result].flatMap((value) => (
      typeof value === 'string' || typeof value === 'number' ? [`${vender}:${value}`] : []
    ));
  });
  const sdkCarrierCodes = safeCarrierCodes(codes);
  const sdkRequestId = safeCarrierRequestId(response.requestId);
  return { sdkCarrierCodes: sdkCarrierCodes.length ? sdkCarrierCodes : undefined, sdkRequestId };
}
