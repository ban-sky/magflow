export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, code = 'bad_request') =>
  new AppError(400, code, message);

export const unauthorized = (message = '请先登录', code = 'unauthorized') =>
  new AppError(401, code, message);

export const forbidden = (message = '没有权限执行该操作', code = 'forbidden') =>
  new AppError(403, code, message);

export const notFound = (message = '资源不存在', code = 'not_found') =>
  new AppError(404, code, message);

export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message);

export const tooManyRequests = (message = '请求过于频繁，请稍后再试', code = 'rate_limited') =>
  new AppError(429, code, message);
