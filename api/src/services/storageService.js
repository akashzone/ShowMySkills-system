const DEFAULT_TIMEOUT_MS = 15000;

const createHttpError = (message, statusCode = 500, cause = null) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (cause) err.cause = cause;
  return err;
};

/**
 * Read and validate XyphX centralized storage configuration from environment.
 * Never hardcodes credentials or falls back to default secrets.
 */
export const getStorageConfig = () => {
  const baseUrl = (process.env.STORAGE_BASE_URL || '').trim().replace(/\/+$/, '');
  const productId = (process.env.STORAGE_PRODUCT_ID || '').trim();
  const productKey = (process.env.STORAGE_PRODUCT_KEY || '').trim();
  const productSecret = (process.env.STORAGE_PRODUCT_SECRET || '').trim();

  const missing = [];
  if (!baseUrl) missing.push('STORAGE_BASE_URL');
  if (!productId) missing.push('STORAGE_PRODUCT_ID');
  if (!productKey) missing.push('STORAGE_PRODUCT_KEY');
  if (!productSecret) missing.push('STORAGE_PRODUCT_SECRET');

  if (missing.length > 0) {
    throw createHttpError(
      `Centralized storage configuration is incomplete. Missing: ${missing.join(', ')}`,
      500
    );
  }

  const parsedTimeout = Number(process.env.STORAGE_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_TIMEOUT_MS;

  return {
    baseUrl,
    productId,
    productKey,
    productSecret,
    timeoutMs,
  };
};

export const isStorageConfigured = () => {
  try {
    getStorageConfig();
    return true;
  } catch {
    return false;
  }
};

const buildAuthHeaders = (config) => ({
  'X-Product-ID': config.productId,
  'X-Product-Key': config.productKey,
  'X-Product-Secret': config.productSecret,
});

const parseResponseBody = async (response) => {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
};

const executeFetchWithTimeout = async (url, options, timeoutMs, fetchImpl = globalThis.fetch) => {
  if (typeof fetchImpl !== 'function') {
    throw createHttpError('Fetch API is not available in this runtime', 500);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
      throw createHttpError('Storage service request timed out', 504, err);
    }
    throw createHttpError('Storage service is currently unavailable', 503, err);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Upload a file buffer to XyphX centralized storage.
 * Endpoint: POST {STORAGE_BASE_URL}/files/upload
 */
export const uploadFile = async (
  { buffer, originalName, mimeType, userId, projectId } = {},
  { fetchImpl = globalThis.fetch } = {}
) => {
  const config = getStorageConfig();

  if (!buffer || (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) || buffer.length === 0) {
    throw createHttpError('Invalid upload request: file content is empty or missing', 400);
  }

  if (!userId || !String(userId).trim()) {
    throw createHttpError('Authenticated user ID is required for storage upload', 401);
  }

  const formData = new FormData();
  const blob = new Blob([buffer], { type: mimeType || 'application/octet-stream' });
  formData.append('file', blob, originalName || 'upload');
  formData.append('userId', String(userId).trim());

  if (projectId !== undefined && projectId !== null && String(projectId).trim()) {
    formData.append('projectId', String(projectId).trim());
  }

  const response = await executeFetchWithTimeout(
    `${config.baseUrl}/files/upload`,
    {
      method: 'POST',
      headers: buildAuthHeaders(config),
      body: formData,
    },
    config.timeoutMs,
    fetchImpl
  );

  const payload = await parseResponseBody(response);

  if (!response.ok) {
    const upstreamMsg =
      payload?.message || payload?.error || `Storage upload failed with status ${response.status}`;
    const status = response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 403
      ? response.status
      : 502;
    throw createHttpError(upstreamMsg, status);
  }

  const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  const fileId = data?.fileId;
  const url = data?.url;

  if (!fileId || typeof fileId !== 'string' || !url || typeof url !== 'string') {
    throw createHttpError('Invalid response from storage service: missing fileId or url', 502);
  }

  return {
    fileId: fileId.trim(),
    originalName: data.originalName || originalName || '',
    mimeType: data.mimeType || mimeType || '',
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : buffer.length,
    url: url.trim(),
  };
};

/**
 * Delete a file from XyphX centralized storage.
 * Endpoint: DELETE {STORAGE_BASE_URL}/files/{fileId}
 */
export const deleteFile = async (
  { fileId, userId } = {},
  { fetchImpl = globalThis.fetch } = {}
) => {
  const config = getStorageConfig();

  if (!fileId || typeof fileId !== 'string' || !fileId.trim()) {
    throw createHttpError('Storage fileId is required for deletion', 400);
  }

  if (!userId || !String(userId).trim()) {
    throw createHttpError('Authenticated user ID is required for storage deletion', 401);
  }

  const normalizedFileId = fileId.trim();

  const response = await executeFetchWithTimeout(
    `${config.baseUrl}/files/${encodeURIComponent(normalizedFileId)}`,
    {
      method: 'DELETE',
      headers: {
        ...buildAuthHeaders(config),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId: String(userId).trim() }),
    },
    config.timeoutMs,
    fetchImpl
  );

  const payload = await parseResponseBody(response);

  if (!response.ok) {
    const upstreamMsg =
      payload?.message || payload?.error || `Storage deletion failed with status ${response.status}`;
    const status = response.status === 404 ? 404 : response.status === 403 ? 403 : 502;
    throw createHttpError(upstreamMsg, status);
  }

  return {
    success: true,
    fileId: normalizedFileId,
  };
};

/**
 * Best-effort deletion of a superseded file after DB update succeeds.
 * Retries once on transient errors and logs structured reconciliation details if deletion still fails.
 */
export const deleteSupersededFile = async (
  { fileId, userId, context = 'unknown' },
  { fetchImpl = globalThis.fetch } = {}
) => {
  if (!fileId || typeof fileId !== 'string' || !fileId.trim()) {
    return { deleted: false, skipped: true, reason: 'missing_file_id' };
  }

  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await deleteFile({ fileId, userId }, { fetchImpl });
      return { deleted: true, fileId: fileId.trim(), attempt };
    } catch (err) {
      lastError = err;
      // Do not retry 404 (already absent) or 400/401/403
      if (err?.statusCode === 404) {
        return { deleted: false, notFound: true, fileId: fileId.trim() };
      }
      if (err?.statusCode && err.statusCode < 500) {
        break;
      }
    }
  }

  console.error(
    JSON.stringify({
      event: 'STORAGE_ORPHANED_FILE_RECONCILIATION_REQUIRED',
      context,
      fileId: fileId.trim(),
      userId: String(userId),
      error: lastError?.message || 'Unknown deletion error',
      timestamp: new Date().toISOString(),
    })
  );

  return {
    deleted: false,
    error: lastError?.message || 'Unknown deletion error',
    fileId: fileId.trim(),
  };
};

/**
 * Compensating cleanup: delete a newly uploaded file if the subsequent DB update fails.
 */
export const compensateFailedDbUpdate = async (
  { fileId, userId, context = 'unknown' },
  { fetchImpl = globalThis.fetch } = {}
) => {
  if (!fileId || typeof fileId !== 'string' || !fileId.trim()) {
    return { cleanedUp: false, skipped: true };
  }

  try {
    await deleteFile({ fileId, userId }, { fetchImpl });
    return { cleanedUp: true, fileId: fileId.trim() };
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'STORAGE_COMPENSATION_CLEANUP_FAILED',
        context,
        fileId: fileId.trim(),
        userId: String(userId),
        error: err?.message || 'Unknown cleanup error',
        timestamp: new Date().toISOString(),
      })
    );
    return { cleanedUp: false, error: err?.message, fileId: fileId.trim() };
  }
};

export const storageService = {
  getStorageConfig,
  isStorageConfigured,
  uploadFile,
  deleteFile,
  deleteSupersededFile,
  compensateFailedDbUpdate,
};

export default storageService;
