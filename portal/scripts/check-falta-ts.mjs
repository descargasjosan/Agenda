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

// Estructura de una fila
const { data: sample } = await supabase.from('worker_control_data').select('*').limit(2);
console.log('Ejemplo fila:', JSON.stringify(sample?.[0], null, 1));

// Buscar faltas: el valor está dentro de data JSON
const { data: all } = await supabase.from('worker_control_data').select('id, data, created_at, updated_at').limit(5000);
const faltas = (all || []).filter(r => r.data?.value === 'F').sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).slice(0, 10);
console.log(`\n${(all||[]).filter(r=>r.data?.value==='F').length} faltas en worker_control_data. Últimas 10:`);
for (const f of faltas) {
  console.log(`  worker=${f.data.worker_id} | ${f.data.date} | created=${f.created_at} | updated=${f.updated_at}`);
}
