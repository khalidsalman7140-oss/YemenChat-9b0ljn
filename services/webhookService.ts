// YemenChat - Webhook Service Layer
// Replit Integration Bridge | "كلمة الفاتح" Protected
// NOTE: Local persistence handled by Supabase via RequestsContext
// This service handles optional Replit webhook forwarding only.

import { API_CONFIG } from '@/constants/config';

// ============================================================
// DATA TYPES
// ============================================================
export interface ServiceRequest {
  id: string;
  timestamp: string;
  name: string;
  phone: string;
  serviceType: string;
  description: string;
  userData?: string;
  status: 'pending' | 'sent' | 'failed';
}

export interface WebhookPayload {
  source: 'yemenchat-onspace-site';
  version: '1.0';
  timestamp: string;
  data: ServiceRequest;
}

// In-memory fallback (no AsyncStorage dependency)
const _localCache: ServiceRequest[] = [];

export async function saveRequestLocally(request: ServiceRequest): Promise<void> {
  _localCache.unshift(request);
  if (_localCache.length > 500) _localCache.length = 500;
}

export async function getLocalRequests(): Promise<ServiceRequest[]> {
  return [..._localCache];
}

export async function updateRequestStatus(
  id: string,
  status: ServiceRequest['status']
): Promise<void> {
  const req = _localCache.find((r) => r.id === id);
  if (req) req.status = status;
}

// ============================================================
// WEBHOOK BRIDGE - Send to Replit Backend
// ============================================================
export async function sendToReplitWebhook(
  request: ServiceRequest
): Promise<{ success: boolean; message: string }> {
  const payload: WebhookPayload = {
    source: 'yemenchat-onspace-site',
    version: '1.0',
    timestamp: new Date().toISOString(),
    data: request,
  };

  for (let attempt = 1; attempt <= API_CONFIG.RETRY_ATTEMPTS; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.TIMEOUT_MS);

      const response = await fetch(
        `${API_CONFIG.REPLIT_BASE_URL}${API_CONFIG.ENDPOINTS.submitRequest}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            [API_CONFIG.SECRET_KEY_HEADER]: API_CONFIG.SECRET_KEY_PLACEHOLDER,
            'X-Source': 'yemenchat-onspace',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }
      );

      clearTimeout(timeoutId);

      if (response.ok) {
        await updateRequestStatus(request.id, 'sent');
        return { success: true, message: 'تم إرسال الطلب بنجاح' };
      }
    } catch {
      if (attempt === API_CONFIG.RETRY_ATTEMPTS) {
        await updateRequestStatus(request.id, 'failed');
        return {
          success: false,
          message: 'تم حفظ طلبك محلياً وسيُرسل فور توفر الاتصال',
        };
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }

  return { success: false, message: 'فشل الاتصال - تم الحفظ محلياً' };
}

// ============================================================
// MAIN SUBMIT FUNCTION
// ============================================================
export async function submitServiceRequest(data: {
  name: string;
  phone: string;
  serviceType: string;
  description: string;
  userData?: string;
}): Promise<{ success: boolean; message: string; requestId: string }> {
  const request: ServiceRequest = {
    id: `YC-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
    timestamp: new Date().toISOString(),
    status: 'pending',
    ...data,
  };

  await saveRequestLocally(request);
  const result = await sendToReplitWebhook(request);

  return { ...result, requestId: request.id };
}

export async function retryPendingRequests(): Promise<void> {
  const requests = await getLocalRequests();
  const pending = requests.filter((r) => r.status === 'pending' || r.status === 'failed');
  for (const request of pending) {
    await sendToReplitWebhook(request);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
