// P7-2: the health function. The logic is in handler.ts; this file connects it to the database and auth.
import { createClient } from '@supabase/supabase-js';
import { logged, reportError } from '../_shared/log.ts';
import { handle } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(
  logged('health', (req, log) =>
    handle(req, {
      async database(signal) {
        // the smallest read there is: one row's id from a table every project has (the SRD import fills it)
        const { error } = await admin.from('srd_resources').select('id').limit(1).abortSignal(signal);
        if (error) throw new Error(error.message);
      },
      async auth(signal) {
        const res = await fetch(`${url}/auth/v1/health`, { headers: { apikey: key }, signal });
        await res.body?.cancel();
        if (!res.ok) throw new Error(`auth answered ${res.status}`);
      },
      onFailure: (part, e) => reportError(log, `health: ${part} is down`, e),
    }),
  ),
);
