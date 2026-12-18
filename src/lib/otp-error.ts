/**
 * 验证码发送通道错误：把第三方（阿里云 / 腾讯云）的原始错误码带出来，
 * 让 API 层可以按 code 映射成用户看得懂的中文提示和正确的 HTTP 状态。
 */
export class OtpProviderError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly providerMessage?: string;

  constructor(code: string, message: string, httpStatus = 0, providerMessage?: string) {
    super(message);
    this.name = 'OtpProviderError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.providerMessage = providerMessage;
  }
}

export function isOtpProviderError(err: unknown): err is OtpProviderError {
  return err instanceof OtpProviderError || (err instanceof Error && err.name === 'OtpProviderError');
}