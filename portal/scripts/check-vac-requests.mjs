import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const line of fs.readFileSync(path.resolve(__dirname, '../.env.local'), 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i > 0) process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const { data: reqs } = await supabase.from('vacation_requests').select('*').order('created_at', { ascending: false }).limit(30);
for (const r of reqs || []) {
  console.log(`${r.worker_name} | ${r.start_date} -> ${r.end_date} | days=${r.days} | ${r.status} | created=${r.created_at} | resolved=${r.resolved_at || '-'}`);
}
