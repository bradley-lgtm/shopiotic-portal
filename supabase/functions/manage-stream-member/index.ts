import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { create } from 'https://deno.land/x/djwt@v3.0.2/mod.ts';

const STREAM_API_KEY = Deno.env.get('STREAM_API_KEY') || '39s5shwef5jf';
const STREAM_SECRET  = Deno.env.get('STREAM_SECRET')!;

async function streamServerToken(): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(STREAM_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return create({ alg: 'HS256', typ: 'JWT' }, { server: true }, key);
}

async function patchChannel(channelId: string, body: string, token: string) {
  return fetch(
    `https://chat.stream-io-api.com/channels/messaging/${channelId}?api_key=${STREAM_API_KEY}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': token, 'stream-auth-type': 'jwt' },
      body,
    },
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type' } });
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const sb = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authErr } = await sb.auth.getUser();
    if (authErr || !user) return new Response('Unauthorized', { status: 401 });

    const { clientId, userId, action } = await req.json();
    if (!clientId || !userId || !['add', 'remove'].includes(action)) {
      return new Response('Bad request', { status: 400 });
    }

    const safeId = clientId.replace(/-/g, '');
    const token  = await streamServerToken();

    // Workers get access to BOTH team and client channels
    const addBody    = JSON.stringify({ add_members:    [{ user_id: userId }] });
    const removeBody = JSON.stringify({ remove_members: [userId] });
    const patchBody  = action === 'add' ? addBody : removeBody;

    await Promise.all([
      patchChannel(`team${safeId}`,   patchBody, token),
      patchChannel(`client${safeId}`, patchBody, token),
    ]);

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
});
