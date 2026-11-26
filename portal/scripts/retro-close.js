// Cierre retroactivo de jornadas olvidadas.
// Replica autoCloseOpenShifts de api/email-alerts.js para todos los dias
// con fichajes anteriores a hoy.
// Uso:  node scripts/retro-close.js          -> dry-run (solo informa)
//       node scripts/retro-close.js --apply  -> inserta los cierres

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { madridDayRangeUtc, madridOffsetMinutes, madridDateStr, lastState } from '../api/_shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Cargar .env.local
for (const line of fs.readFileSync(path.resolve(__dirname, '../.env.local'), 'utf8').split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i > 0) process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
}

const APPLY = process.argv.includes('--apply');
const AUTO_CLOSE_HOUR = 21;
const AUTO_CLOSE_REASON = 'Cerrado automáticamente por olvido de fichaje';
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// Nombres de operarios para el informe
const { data: workers } = await supabase.from('workers').select('id, data');
const names = {};
for (const w of workers || []) names[w.id] = w.data?.name || w.id;

// Fecha mas antigua con fichajes
const { data: first } = await supabase.from('clock_logs').select('ts').order('ts', { ascending: true }).limit(1);
if (!first?.length) { console.log('Sin fichajes.'); process.exit(0); }
const firstDate = madridDateStr(new Date(first[0].ts));
const today = madridDateStr();

console.log(`Rango: ${firstDate} -> ${today} (excluido hoy) | modo: ${APPLY ? 'APLICAR' : 'DRY-RUN'}`);
if (firstDate >= today) { console.log('No hay días anteriores con fichajes.'); process.exit(0); }

let totalClosed = 0;
const cursor = new Date(`${firstDate}T00:00:00`);
while (madridDateStr(cursor) < today) {
  const date = madridDateStr(cursor);
  cursor.setDate(cursor.getDate() + 1);

  const [dayStart, dayEnd] = madridDayRangeUtc(date);
  const { data: logs, error } = await supabase
    .from('clock_logs').select('*')
    .gte('ts', dayStart).lt('ts', dayEnd)
    .order('ts', { ascending: true });
  if (error) { console.error(`${date}: error`, error.message); continue; }
  if (!logs?.length) continue;

  const byWorker = {};
  for (const l of logs) (byWorker[l.worker_id] = byWorker[l.worker_id] || []).push(l);

  const guess = new Date(`${date}T${String(AUTO_CLOSE_HOUR).padStart(2, '0')}:00:00Z`);
  const closeTs = new Date(guess.getTime() - madridOffsetMinutes(guess) * 60000).toISOString();

  const inserts = [];
  const affected = [];
  for (const [wid, wlogs] of Object.entries(byWorker)) {
    const st = lastState(wlogs);
    if (st === 'paused') inserts.push({ worker_id: wid, type: 'pause_end', ts: closeTs, source: 'admin', correction_reason: AUTO_CLOSE_REASON, created_by: 'auto-cierre' });
    if (st === 'in' || st === 'paused') {
      inserts.push({ worker_id: wid, type: 'out', ts: closeTs, source: 'admin', correction_reason: AUTO_CLOSE_REASON, created_by: 'auto-cierre' });
      affected.push(`${names[wid] || wid}${st === 'paused' ? ' (pausa abierta)' : ''}`);
    }
  }

  const outs = inserts.filter(i => i.type === 'out').length;
  if (outs === 0) continue;
  totalClosed += outs;
  console.log(`${date}: ${outs} jornada(s) abierta(s)${APPLY ? ' — cerradas' : ''}`);
  for (const n of affected) console.log(`   - ${n}`);

  if (APPLY) {
    const { error: insErr } = await supabase.from('clock_logs').insert(inserts);
    if (insErr) { console.error(`  ERROR insertando: ${insErr.message}`); totalClosed -= outs; }
  }
}

console.log(`\nTotal jornadas ${APPLY ? 'cerradas' : 'que se cerrarían'}: ${totalClosed}`);
if (!APPLY) console.log('Ejecuta con --apply para insertar los cierres.');
