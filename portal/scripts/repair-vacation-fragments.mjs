// Repara registros de Vacaciones partidos en festivos:
//  - Fusiona fragmentos separados SOLO por dias festivos en un unico bloque
//  - Elimina registros de Vacaciones que cubren exclusivamente festivos
// Uso: node scripts/repair-vacation-fragments.mjs          -> dry-run
//      node scripts/repair-vacation-fragments.mjs --apply  -> aplica

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { getCustomHolidayDates, isHolidayDate } from '../api/_holidays.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const line of fs.readFileSync(path.resolve(__dirname, '../.env.local'), 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i > 0) process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
}
const APPLY = process.argv.includes('--apply');
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const DAY = 86400000;

const customSet = await getCustomHolidayDates(supabase);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const t = (s) => new Date(s + 'T00:00:00').getTime();
const isHol = (s) => isHolidayDate(s, customSet);
const allHolidays = (fromS, toS) => { for (let m = t(fromS); m <= t(toS); m += DAY) if (!isHol(iso(new Date(m)))) return false; return true; };
const daysBetween = (a, b) => Math.round((t(b) - t(a)) / DAY) + 1;

const { data: rows } = await supabase.from('workers').select('id, data');
let changedWorkers = 0;

for (const row of rows || []) {
  const w = row.data;
  const recs = w.statusRecords || [];
  const vacs = recs.filter(r => r.status === 'Vacaciones' || r.status === 'VACACIONES');
  const others = recs.filter(r => r.status !== 'Vacaciones' && r.status !== 'VACACIONES');
  if (vacs.length === 0) continue;

  // Eliminar registros que cubren SOLO festivos (residuos de splits)
  const removable = vacs.filter(r => r.startDate && r.endDate && allHolidays(r.startDate, r.endDate));
  let keep = vacs.filter(r => !(r.startDate && r.endDate && allHolidays(r.startDate, r.endDate)));

  // Fusionar cadenas separadas solo por festivos (iterar hasta fijo)
  keep.sort((a, b) => a.startDate.localeCompare(b.startDate));
  const merged = [];
  for (const r of keep) {
    const last = merged[merged.length - 1];
    if (last && r.startDate <= (last.endDate || '9999-12-31')) {
      // solapan: extender (si last es indefinido, no acortar)
      if (last.endDate && r.endDate && r.endDate > last.endDate) last.endDate = r.endDate;
      continue;
    }
    const gapStart = new Date(t(last?.endDate || r.startDate) + DAY);
    const gapEnd = new Date(t(r.startDate) - DAY);
    if (last && last.endDate && allHolidays(iso(gapStart), iso(gapEnd))) {
      last.endDate = r.endDate;
      continue;
    }
    merged.push({ ...r });
  }
  for (const m of merged) m.totalDays = m.endDate ? daysBetween(m.startDate, m.endDate) : daysBetween(m.startDate, '9999-12-31');

  const changed = removable.length > 0 || merged.length !== vacs.length;
  if (!changed) continue;

  changedWorkers++;
  console.log(`\n=== ${w.code} ${w.name} ===`);
  for (const r of vacs) console.log(`  antes: ${r.startDate} -> ${r.endDate} (${r.totalDays}d)`);
  for (const r of merged) console.log(`  ahora: ${r.startDate} -> ${r.endDate} (${r.totalDays}d)`);
  for (const r of removable) console.log(`  eliminado (solo festivos): ${r.startDate} -> ${r.endDate}`);

  if (APPLY) {
    const newRecords = [...others, ...merged].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
    const newData = { ...w, statusRecords: newRecords };
    const { error } = await supabase.from('workers').update({ data: newData }).eq('id', row.id);
    if (error) console.error('  ERROR guardando:', error.message);
  }
}

console.log(`\n${APPLY ? 'Aplicado a' : 'Se cambiarían (dry-run)'} ${changedWorkers} operario(s)`);
