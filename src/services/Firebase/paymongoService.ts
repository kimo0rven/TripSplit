import { auth } from '@/config/firebase';
import type { Settlement } from '@/types/expenses';

const configuredUrl = (process.env.EXPO_PUBLIC_PAYMONGO_SERVER_URL || '').trim();

const publicKey = (() => {
  const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  return key.startsWith('sb_secret_') ? '' : key;
})();

export const payMongoServerUrl = configuredUrl.replace(/\/$/, '');

export const payMongoEnabled =
  (process.env.EXPO_PUBLIC_PAYMONGO_ENABLED || '').trim().toLowerCase() === 'true';

export const payMongoConfigured = (): boolean => payMongoEnabled && Boolean(payMongoServerUrl);

export interface PayMongoSetup {
  ready: boolean;
  methods: string[];
  minimum: number;
  problem: string | null;
  records: boolean;
}

export interface PayMongoCheckout {
  sessionId: string;
  checkoutUrl: string;
  amount: number;
  rate?: number;
}

export interface PayMongoResult {
  status: 'paid' | 'failed' | 'cancelled' | 'open' | string;
  amount: number;
  method?: string;
  last4?: string;
  reference?: string;
  brand?: string;
  paymentId?: string;
  checkoutId?: string;
  paidAt?: string;
  fee?: number;
  settlement?: Settlement;
}

type RequestOptions = {
  method: string;
  body?: string;
  firebaseToken?: string;
};

const call = async (path: string, init: RequestOptions, timeoutMs = 15_000) => {
  if (!payMongoServerUrl) {
    throw new Error('Payments are not set up in this build.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${payMongoServerUrl}${path}`, {
      method: init.method,
      body: init.body,
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        ...(publicKey ? { apikey: publicKey, authorization: `Bearer ${publicKey}` } : {}),
        ...(init.firebaseToken ? { 'x-firebase-token': init.firebaseToken } : {}),
      },
    });

    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload.ok !== 'boolean') {
      if (response.status === 404) {
        throw new Error(
          'The payment function is not deployed yet. Run npm run pay:deploy, then try again.',
        );
      }
      throw new Error(payload?.message || `The payment service answered ${response.status}.`);
    }
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || `The payment service answered ${response.status}.`);
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
};

export const fetchPayMongoSetup = async (): Promise<PayMongoSetup> => {
  const payload = await call('/config', { method: 'GET' }, 8_000);
  if (typeof payload.ready !== 'boolean') {
    return {
      ready: false,
      methods: [],
      minimum: 20,
      problem: 'The payment function on Supabase is out of date. Run npm run pay:deploy.',
      records: false,
    };
  }
  return {
    ready: payload.ready === true,
    methods: Array.isArray(payload.methods) ? payload.methods.map(String) : [],
    minimum: Number(payload.minimum) || 20,
    problem: typeof payload.problem === 'string' ? payload.problem : null,
    records: payload.records === true,
  };
};

export const startPayMongoCheckout = async (input: {
  amount: number;
  currency: string;
  title: string;
  description?: string;
  tripId: string;
  to: string;
  kind: 'full' | 'partial';
  settledOn: string;
  note?: string;
}): Promise<PayMongoCheckout> => {
  const firebaseToken = await auth.currentUser?.getIdToken().catch(() => undefined);
  const payload = await call('/checkout', {
    method: 'POST',
    firebaseToken,
    body: JSON.stringify(input),
  });

  const sessionId = String(payload.sessionId || '');
  const checkoutUrl = String(payload.checkoutUrl || '');
  if (!sessionId || !checkoutUrl) {
    throw new Error('The payment service did not return a checkout link.');
  }

  return {
    sessionId,
    checkoutUrl,
    amount: Number(payload.amount) || input.amount,
    ...(Number(payload.rate) > 0 ? { rate: Number(payload.rate) } : {}),
  };
};

export const checkPayMongoSession = async (sessionId: string): Promise<PayMongoResult> => {
  const payload = await call(`/session/${encodeURIComponent(sessionId)}`, { method: 'GET' });
  return {
    status: String(payload.status || 'open'),
    amount: Number(payload.amount) || 0,
    method: payload.method ? String(payload.method) : undefined,
    last4: payload.last4 ? String(payload.last4) : undefined,
    reference: payload.sessionId ? String(payload.sessionId) : undefined,
    brand: payload.brand ? String(payload.brand) : undefined,
    paymentId: payload.paymentId ? String(payload.paymentId) : undefined,
    checkoutId: payload.checkoutId ? String(payload.checkoutId) : undefined,
    paidAt: payload.paidAt ? String(payload.paidAt) : undefined,
    fee: Number.isFinite(Number(payload.fee)) ? Number(payload.fee) : undefined,
    ...(payload.recorded && payload.settlement?.id
      ? { settlement: payload.settlement as Settlement }
      : {}),
  };
};

export const confirmPayMongo = async (
  sessionId: string,
  { tries = 6, waitMs = 2_000 } = {},
): Promise<PayMongoResult> => {
  const pause = () => new Promise((resolve) => setTimeout(resolve, waitMs));

  let result = await checkPayMongoSession(sessionId);
  for (let attempt = 1; attempt < tries && result.status === 'open'; attempt += 1) {
    await pause();
    result = await checkPayMongoSession(sessionId);
  }
  return result;
};
