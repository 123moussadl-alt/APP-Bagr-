import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

function base64UrlToBytes(str: string): Uint8Array {
  const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, data);
  return new Uint8Array(sig);
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  // Web Push lengths (16, 12, 32) all fit cleanly in a single SHA-256 block (<= 32 bytes)
  const blockInput = concatBytes(info, new Uint8Array([1]));
  const okm = await hmacSha256(prk, blockInput);
  return okm.slice(0, length);
}

async function createVapidJwt(
  audience: string,
  subject: string,
  publicKeyB64Url: string,
  privateKeyB64Url: string
): Promise<string> {
  const pubBytes = base64UrlToBytes(publicKeyB64Url);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('VAPID_PUBLIC_KEY must be an uncompressed 65-byte P-256 key (base64url).');
  }
  const x = bytesToBase64Url(pubBytes.slice(1, 33));
  const y = bytesToBase64Url(pubBytes.slice(33, 65));
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x,
    y,
    d: privateKeyB64Url.trim(),
    ext: true
  };

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const enc = new TextEncoder();
  const header = bytesToBase64Url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = bytesToBase64Url(enc.encode(JSON.stringify({ aud: audience, exp, sub: subject })));
  const unsigned = `${header}.${payload}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    enc.encode(unsigned)
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${unsigned}.${sigB64}`;
}

async function encryptWebPushPayload(
  plaintext: string,
  p256dhB64Url: string,
  authB64Url: string
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const uaPublicBytes = base64UrlToBytes(p256dhB64Url);
  const authSecret = base64UrlToBytes(authB64Url);

  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    uaPublicBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublicKey }, asKeyPair.privateKey, 256)
  );

  // RFC 8291 Section 3.3: IKM derivation
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublicBytes, asPublicRaw);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);

  // RFC 8291 Section 3.4 + RFC 8188 aes128gcm
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, enc.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const paddedPlaintext = concatBytes(enc.encode(plaintext), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, paddedPlaintext)
  );

  // RFC 8188 record header: salt (16) + rs (4, BE = 4096) + idlen (1 = 65) + as_public (65)
  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);
  const idLen = new Uint8Array([asPublicRaw.length]);
  return concatBytes(salt, rsBytes, idLen, asPublicRaw, ciphertext);
}

interface NotificationRecord {
  id: string;
  recipient_user_id?: string | null;
  recipient_role?: string | null;
  school_id?: string | null;
  type: string;
  title: string;
  body: string;
  url?: string | null;
  payload?: Record<string, unknown> | null;
}

interface PushSubRow {
  id: string;
  user_id: string;
  role?: string | null;
  school_id?: string | null;
  subscription_json: {
    endpoint?: string;
    keys?: {
      p256dh?: string;
      auth?: string;
    };
  };
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const url = new URL(request.url);
  const vapidPublicKey = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim();
  const vapidPrivateKey = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim();
  const vapidSubject = (Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@ceb-bagre.bf').trim();

  if (request.method === 'GET') {
    if (url.searchParams.get('action') === 'vapid-public-key') {
      return respond(200, { publicKey: vapidPublicKey || null });
    }
    return respond(200, { ok: true, configured: !!(vapidPublicKey && vapidPrivateKey) });
  }

  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return respond(500, { error: 'Missing Supabase server configuration.' });
  }
  if (!vapidPublicKey || !vapidPrivateKey) {
    return respond(500, { error: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY secrets are not configured.' });
  }

  let body: { record?: NotificationRecord; notification_id?: string; id?: string } = {};
  try {
    body = await request.json();
  } catch {
    return respond(400, { error: 'Invalid JSON body.' });
  }

  const notificationId = body.record?.id || body.notification_id || body.id;
  if (!notificationId) {
    return respond(400, { error: 'Notification id is required.' });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  // Atomically claim the notification so webhook + client trigger never double-send the same alert.
  const { data: claimed, error: claimError } = await adminClient
    .from('notifications')
    .update({ push_sent_at: new Date().toISOString() })
    .eq('id', notificationId)
    .is('push_sent_at', null)
    .select('*')
    .maybeSingle();

  if (claimError) {
    return respond(500, { error: claimError.message });
  }
  if (!claimed) {
    return respond(200, { ok: true, skipped: 'already_dispatched_or_missing' });
  }

  const record = claimed as NotificationRecord;

  // Resolve target subscriptions
  let subscriptions: PushSubRow[] = [];
  if (record.recipient_user_id) {
    const { data, error } = await adminClient
      .from('push_subscriptions')
      .select('id,user_id,role,school_id,subscription_json')
      .eq('user_id', record.recipient_user_id);
    if (error) return respond(500, { error: error.message });
    subscriptions = (data || []) as PushSubRow[];
  } else if (record.recipient_role === 'super_admin' || record.recipient_role === 'admin_principal') {
    const { data, error } = await adminClient
      .from('push_subscriptions')
      .select('id,user_id,role,school_id,subscription_json')
      .in('role', ['super_admin', 'admin_principal']);
    if (error) return respond(500, { error: error.message });
    subscriptions = (data || []) as PushSubRow[];
  } else if (record.recipient_role) {
    let subQuery = adminClient
      .from('push_subscriptions')
      .select('id,user_id,role,school_id,subscription_json')
      .eq('role', record.recipient_role);
    if (record.school_id) {
      subQuery = subQuery.eq('school_id', record.school_id);
    }
    const { data, error } = await subQuery;
    if (error) return respond(500, { error: error.message });
    subscriptions = (data || []) as PushSubRow[];

    // Fallback: match director profiles assigned to the school if push_subscriptions.school_id was null
    if (!subscriptions.length && record.school_id) {
      const { data: profiles } = await adminClient
        .from('profiles')
        .select('id')
        .eq('role', record.recipient_role)
        .or(`school_id.eq.${record.school_id},ecole_id.eq.${record.school_id}`);
      const ids = (profiles || []).map(p => p.id).filter(Boolean);
      if (ids.length) {
        const { data: fallbackSubs } = await adminClient
          .from('push_subscriptions')
          .select('id,user_id,role,school_id,subscription_json')
          .in('user_id', ids);
        subscriptions = (fallbackSubs || []) as PushSubRow[];
      }
    }
  }

  // Deduplicate by endpoint
  const byEndpoint = new Map<string, PushSubRow>();
  for (const sub of subscriptions) {
    const ep = sub.subscription_json?.endpoint;
    if (ep && !byEndpoint.has(ep)) byEndpoint.set(ep, sub);
  }
  const uniqueSubs = Array.from(byEndpoint.values());

  const pushPayload = JSON.stringify({
    title: record.title || "Educ'CEB Bagré",
    body: record.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    url: record.url || '/',
    tag: `${record.type || 'notif'}-${record.id}`,
    notificationId: record.id,
    data: {
      url: record.url || '/',
      notificationId: record.id,
      type: record.type,
      ...(record.payload || {})
    }
  });

  let sent = 0;
  let removed = 0;
  const failures: Array<{ id: string; status?: number; error?: string }> = [];

  for (const sub of uniqueSubs) {
    const endpoint = sub.subscription_json?.endpoint || '';
    const p256dh = sub.subscription_json?.keys?.p256dh || '';
    const auth = sub.subscription_json?.keys?.auth || '';
    if (!endpoint || !p256dh || !auth) continue;

    try {
      const endpointOrigin = new URL(endpoint).origin;
      const jwt = await createVapidJwt(endpointOrigin, vapidSubject, vapidPublicKey, vapidPrivateKey);
      const encryptedBody = await encryptWebPushPayload(pushPayload, p256dh, auth);

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high'
        },
        body: encryptedBody
      });

      if (res.ok || res.status === 201) {
        sent += 1;
      } else if (res.status === 404 || res.status === 410) {
        await adminClient.from('push_subscriptions').delete().eq('id', sub.id);
        removed += 1;
      } else {
        const errText = await res.text().catch(() => '');
        failures.push({ id: sub.id, status: res.status, error: errText.slice(0, 200) });
      }
    } catch (err) {
      failures.push({ id: sub.id, error: err instanceof Error ? err.message : String(err) });
    }
  }

  return respond(200, {
    ok: true,
    notificationId: record.id,
    targeted: uniqueSubs.length,
    sent,
    removed,
    failures
  });
});
