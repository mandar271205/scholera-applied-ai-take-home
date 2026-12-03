export type SafeError = { category:string; httpStatus:number|null };
export function classifyGradingError(caught: unknown, depth = 0): SafeError {
  // Read only allowlisted metadata; never inspect message, headers or response body.
  const value = caught as { statusCode?:unknown; name?:unknown; code?:unknown; lastError?:unknown } | null;
  const code = value?.statusCode;
  const httpStatus = typeof code === 'number' && Number.isInteger(code) && code >= 100 && code <= 599 ? code : null;
  // Installed SDK RetryError exposes lastError. Inspect its safe metadata only;
  // do not serialize its errors array or infer a transport retry count from it.
  if (httpStatus === null && value?.name === 'AI_RetryError' && depth < 3 && value.lastError !== undefined) return classifyGradingError(value.lastError, depth + 1);
  let category = 'grading_call_failed';
  if (httpStatus === 401 || httpStatus === 403 || value?.name === 'AI_LoadAPIKeyError') category = 'authentication_or_permission';
  else if (httpStatus === 429) category = 'rate_limit_or_quota';
  else if (httpStatus === 400 || httpStatus === 404 || httpStatus === 422 || value?.name === 'AI_NoSuchModelError' || value?.name === 'AI_InvalidArgumentError') category = 'model_unavailable_or_invalid_configuration';
  else if (httpStatus === 408 || httpStatus === 504 || value?.name === 'TimeoutError' || value?.code === 'ETIMEDOUT' || value?.code === 'UND_ERR_CONNECT_TIMEOUT') category = 'timeout';
  else if (httpStatus !== null && httpStatus >= 500) category = 'transient_provider_or_server';
  return { category, httpStatus };
}
