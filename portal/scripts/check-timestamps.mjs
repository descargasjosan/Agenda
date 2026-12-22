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

// 1. Columnas de worker_control_data
const { data: wc, error: e1 } = await supabase.from('worker_control_data').select('*').limit(1);
console.log('worker_control_data cols:', wc?.[0] ? Object.keys(wc[0]) : 'vacía/error', e1?.message || '');

// 2. Columnas de workers
const { data: w, error: e2 } = await supabase.from('workers').select('*').limit(1);
console.log('workers cols:', w?.[0] ? Object.keys(w[0]) : 'vacía/error', e2?.message || '');

// 3. Alguna fila F de ejemplo con timestamps
const { data: fs_ } = await supabase.from('worker_control_data').select('*').eq('value', 'F').order('date', { ascending: false }).limit(5);
console.log('\nÚltimas faltas (worker_control_data):');
for (const f of fs_ || []) console.log(`  ${f.worker_id} | ${f.date} | F | created=${f.created_at || '-'} updated=${f.updated_at || '-'}`);
