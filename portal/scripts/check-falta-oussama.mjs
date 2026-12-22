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

// Buscar a Oussama
const { data: workers } = await supabase.from('workers').select('id, data, updated_at');
const oussama = (workers || []).find(w => (w.data?.name || '').toUpperCase().includes('OUSSAMA'));
if (!oussama) { console.log('No encontrado'); process.exit(0); }
const w = oussama.data;
console.log(`=== ${w.code} ${w.name} (${oussama.id}) | ficha updated_at=${oussama.updated_at} ===\n`);

// Registros que cubran el 21/12/2026
const target = '2026-12-21';
for (const r of (w.statusRecords || [])) {
  const covers = r.startDate <= target && (r.endDate || '9999-12-31') >= target;
  const mark = r.createdAt ? ` | marcado=${r.createdAt} por ${r.createdBy || '?'}` : ' | SIN SELLO';
  const upd = r.updatedAt && r.updatedAt !== r.createdAt ? ` | editado=${r.updatedAt} por ${r.updatedBy || '?'}` : '';
  console.log(`${covers ? '>>>' : '   '} ${r.status} | ${r.startDate} -> ${r.endDate || 'IND.'} | ${r.totalDays}d${mark}${upd}`);
}

// Filas de worker_control de ese día
const { data: ctrls } = await supabase.from('worker_control_data').select('*').eq('id', `${oussama.id}-${target}`);
console.log('\nworker_control 21/12:', JSON.stringify(ctrls, null, 1));
