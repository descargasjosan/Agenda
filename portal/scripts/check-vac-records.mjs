// Inspeccionar statusRecords de operarios con vacaciones en dic-2026/ene-2027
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

const { data: workers } = await supabase.from('workers').select('id, data');
for (const row of workers || []) {
  const w = row.data;
  const recs = (w.statusRecords || []).filter(r =>
    (r.startDate || '') <= '2027-01-10' && (r.endDate || '9999-12-31') >= '2026-12-15'
  );
  if (recs.length === 0) continue;
  console.log(`\n=== ${w.code} ${w.name} (${row.id}) ===`);
  for (const r of recs) {
    console.log(`  ${r.status} | ${r.startDate} -> ${r.endDate} | totalDays=${r.totalDays} | id=${r.id}`);
  }
}
