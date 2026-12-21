import { supabase } from './supabaseClient';
import { AuthSessionService } from './authSessionService';

export interface GeminiProxyModelInfo {
  name: string;
  rawName: string;
  displayName: string;
  description: string;
  isFlash: boolean;
  supportedMethods: string[];
}

export type GeminiKeySource = 'env' | 'private_secrets' | 'legacy' | 'none';

export interface GeminiProxyKeyStatusResult {
  ok: boolean;
  configured: boolean;
  source: GeminiKeySource;
  maskedKey: string | null;
  error?: string;
  status?: number;
  proxyUnavailable?: boolean;
}

export interface GeminiProxySaveKeyResult {
  ok: boolean;
  configured?: boolean;
  source?: GeminiKeySource;
  maskedKey?: string | null;
  error?: string;
  status?: number;
  proxyUnavailable?: boolean;
}

export interface GeminiProxyListModelsResult {
  ok: boolean;
  models: GeminiProxyModelInfo[];
  error?: string;
  status?: number;
  proxyUnavailable?: boolean;
}

export interface GeminiProxyGenerateParams {
  prompt: string;
  inlineData?: { mimeType: string; data: string };
  candidateModels?: string[];
}

export interface GeminiProxyGenerateResult {
  ok: boolean;
  text?: string;
  model?: string;
  error?: string;
  status?: number;
  proxyUnavailable?: boolean;
}

interface RawProxyError {
  ok: false;
  error: string;
  status?: number;
  proxyUnavailable: boolean;
}

const BUSINESS_HTTP_STATUSES = new Set([400, 401, 403, 405, 429, 500, 502, 503]);

async function invokeGeminiProxy<T extends Record<string, any>>(
  payload: Record<string, unknown>
): Promise<(T & { ok: true }) | RawProxyError> {
  const token = (AuthSessionService.getSessionToken() || '').trim();

  try {
    const { data, error } = await supabase.functions.invoke('gemini-proxy', {
      body: {
        ...payload,
        sessionToken: token,
      },
      headers: token ? { 'x-session-token': token } : undefined,
    });

    if (error) {
      const err = error as any;
      const ctx = err?.context;
      const status: number | undefined = typeof ctx?.status === 'number' ? ctx.status : undefined;
      const kind = String(err?.name || '');

      let serverMsg = '';
      try {
        if (ctx && typeof ctx.text === 'function') {
          const raw: string = await (typeof ctx.clone === 'function' ? ctx.clone() : ctx).text();
          try {
            const parsed = JSON.parse(raw);
            serverMsg = String(parsed?.error ?? parsed?.message ?? '');
          } catch {
            serverMsg = raw.slice(0, 180);
          }
        }
      } catch {
        // Isi respons tidak terbaca; lanjut dengan info error yang ada
      }

      const message = serverMsg || String(err?.message || 'Gagal menghubungi server Gappy AI.');

      // Bedakan Edge Function belum dideploy / unreachable dari error bisnis/auth (401/403/502/503)
      const isBusinessStatus = status !== undefined && BUSINESS_HTTP_STATUSES.has(status);
      const isNotFoundStatus = status === 404;
      const isFetchOrRelayError =
        kind === 'FunctionsFetchError' ||
        kind === 'FunctionsRelayError' ||
        (!status && /Failed to send a request|Failed to fetch|Not Found|requested function was not found/i.test(message));

      const proxyUnavailable = !isBusinessStatus && (isNotFoundStatus || isFetchOrRelayError);

      return {
        ok: false,
        error: message,
        status,
        proxyUnavailable,
      };
    }

    let parsed: any = data;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        return {
          ok: false,
          error: 'Respons server Gappy AI tidak dapat dibaca.',
          proxyUnavailable: false,
        };
      }
    }

    if (!parsed || parsed.ok !== true) {
      return {
        ok: false,
        error: String(parsed?.error || 'Server Gappy AI mengembalikan status gagal.'),
        proxyUnavailable: false,
      };
    }

    return parsed as T & { ok: true };
  } catch (err: any) {
    return {
      ok: false,
      error: String(err?.message || 'Gagal terhubung ke Edge Function gemini-proxy.'),
      proxyUnavailable: true,
    };
  }
}

export async function checkGeminiKeyStatusViaProxy(): Promise<GeminiProxyKeyStatusResult> {
  const res = await invokeGeminiProxy<{
    configured?: boolean;
    source?: GeminiKeySource;
    maskedKey?: string | null;
  }>({ action: 'key_status' });

  if (!res.ok) {
    return {
      ok: false,
      configured: false,
      source: 'none',
      maskedKey: null,
      error: res.error,
      status: res.status,
      proxyUnavailable: res.proxyUnavailable,
    };
  }

  return {
    ok: true,
    configured: Boolean(res.configured),
    source: res.source || 'none',
    maskedKey: res.maskedKey ?? null,
  };
}

export async function saveGeminiKeyViaProxy(apiKey: string): Promise<GeminiProxySaveKeyResult> {
  const res = await invokeGeminiProxy<{
    configured?: boolean;
    source?: GeminiKeySource;
    maskedKey?: string | null;
  }>({
    action: 'save_api_key',
    apiKey: apiKey.trim(),
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      status: res.status,
      proxyUnavailable: res.proxyUnavailable,
    };
  }

  return {
    ok: true,
    configured: Boolean(res.configured ?? true),
    source: res.source || 'private_secrets',
    maskedKey: res.maskedKey ?? null,
  };
}

export async function listGeminiModelsViaProxy(): Promise<GeminiProxyListModelsResult> {
  const res = await invokeGeminiProxy<{ models?: GeminiProxyModelInfo[] }>({
    action: 'list_models',
  });

  if (!res.ok) {
    return {
      ok: false,
      models: [],
      error: res.error,
      status: res.status,
      proxyUnavailable: res.proxyUnavailable,
    };
  }

  return {
    ok: true,
    models: Array.isArray(res.models) ? res.models : [],
  };
}

export async function generateGeminiViaProxy(
  params: GeminiProxyGenerateParams
): Promise<GeminiProxyGenerateResult> {
  const body: Record<string, unknown> = {
    action: 'generate',
    prompt: params.prompt,
  };

  if (params.inlineData) {
    body.inlineData = params.inlineData;
  }
  if (params.candidateModels && params.candidateModels.length > 0) {
    body.candidateModels = params.candidateModels;
  }

  const res = await invokeGeminiProxy<{ text?: string; model?: string }>(body);

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      status: res.status,
      proxyUnavailable: res.proxyUnavailable,
    };
  }

  return {
    ok: true,
    text: typeof res.text === 'string' ? res.text : '',
    model: typeof res.model === 'string' ? res.model : undefined,
  };
}
