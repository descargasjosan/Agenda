import { createClient } from '@supabase/supabase-js';
import { parseJsonBody } from './_body.js';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Faltan variables de entorno SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  }

  return createClient(url, serviceKey);
}

function verifyPin(worker, pin) {
  if (!pin || pin.trim().length === 0) return false;
  return Boolean(worker.portalPin) && worker.portalPin === String(pin);
}

function getMonthDays(month) {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
}

// Horas de un mes posteriores al día de corte (pasan a la siguiente nómina)
function postCutoffHours(controls, workerId, month, cutoffDay) {
  let sum = 0;
  for (const c of controls) {
    if (c.worker_id !== workerId || c.month !== month) continue;
    const day = parseInt((c.date || '').split('-')[2] || '0', 10);
    const num = parseFloat(c.value);
    if (day > cutoffDay && !isNaN(num)) sum += num;
  }
  return sum;
}

// Mismo criterio que worker-hours.js: meses anteriores al seleccionado
// no liquidados + arrastre de los días posteriores al último corte
function calculateAccumulatedHours(controls, workerId, month) {
  const settledRecs = controls
    .filter(c => {
      if (c.worker_id !== workerId) return false;
      if (c.id !== `${workerId}-${c.month}-settled`) return false;
      if (c.value !== 'L') return false;
      return c.month < month;
    })
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  const lastSettled = settledRecs.length > 0 ? settledRecs[settledRecs.length - 1] : null;
  const lastSettledMonth = lastSettled ? lastSettled.month : null;

  let accumulated = 0;

  for (const control of controls) {
    if (control.worker_id !== workerId) continue;
    if (control.id === `${workerId}-${control.month}-settled`) continue; // Ignorar liquidaciones
    if (control.id === `${workerId}-${control.month}-advance`) continue; // Ignorar anticipos
    if (control.month >= month) continue; // Solo meses anteriores
    if (lastSettledMonth && control.month <= lastSettledMonth) continue; // Excluir hasta el último cierre

    const num = parseFloat(control.value);
    if (!isNaN(num)) {
      accumulated += num;
    }
  }

  // Arrastre: días posteriores al corte del último mes liquidado
  if (lastSettled && lastSettled.settledUntil) {
    const cutoffDay = parseInt(lastSettled.settledUntil.split('-')[2], 10);
    accumulated += postCutoffHours(controls, workerId, lastSettledMonth, cutoffDay);
  }

  return accumulated;
}

export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    const body = await parseJsonBody(req);
    const { dni, pin, month } = body || {};

    if (!dni || !pin) {
      return res.status(400).json({
        error: 'Faltan datos',
        message: 'Debes introducir DNI y PIN'
      });
    }

    const selectedMonth = month || new Date().toISOString().slice(0, 7);
    const normalizedDni = dni.trim().toUpperCase();

    const supabase = getSupabaseClient();

    // Buscar operario por DNI (insensible a mayúsculas/minúsculas)
    const { data: leadRows, error: leadError } = await supabase
      .from('workers')
      .select('id, data')
      .ilike('data->>dni', normalizedDni)
      .limit(1);

    if (leadError) {
      console.error('Error buscando operario:', leadError);
      return res.status(500).json({ error: 'Error interno' });
    }

    const lead = leadRows && leadRows.length > 0
      ? { ...leadRows[0].data, id: leadRows[0].id }
      : null;

    if (!lead || lead.isArchived || !verifyPin(lead, String(pin))) {
      return res.status(401).json({
        error: 'Acceso denegado',
        message: 'DNI o PIN incorrectos'
      });
    }

    if (!lead.isTeamLead) {
      return res.status(403).json({
        error: 'Acceso denegado',
        message: 'No tienes permisos de jefe de equipo'
      });
    }

    // Todos los operarios no archivados
    const { data: workerRows, error: workersError } = await supabase
      .from('workers')
      .select('id, data');

    if (workersError) {
      console.error('Error cargando operarios:', workersError);
      return res.status(500).json({ error: 'Error interno' });
    }

    const workers = (workerRows || [])
      .map(r => ({ ...r.data, id: r.id }))
      .filter(w => !w.isArchived);

    // Registros de control de todos los meses hasta el seleccionado
    // (paginado: la tabla puede superar el límite de 1000 filas por consulta)
    const controls = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data: page, error: controlsError } = await supabase
        .from('worker_control_data')
        .select('data')
        .lte('data->>month', selectedMonth)
        .range(from, from + PAGE - 1);

      if (controlsError) {
        console.error('Error cargando controles:', controlsError);
        return res.status(500).json({ error: 'Error interno' });
      }

      for (const row of page || []) {
        if (row.data) controls.push(row.data);
      }
      if (!page || page.length < PAGE) break;
    }

    const team = workers.map(w => {
      let monthHours = 0;
      for (const c of controls) {
        if (c.worker_id !== w.id || c.month !== selectedMonth) continue;
        if (c.id === `${w.id}-${selectedMonth}-settled`) continue;
        if (c.id === `${w.id}-${selectedMonth}-advance`) continue;
        const num = parseFloat(c.value);
        if (!isNaN(num)) monthHours += num;
      }
      const accumulated = calculateAccumulatedHours(controls, w.id, selectedMonth);
      return {
        workerId: w.id,
        code: w.code || '',
        name: w.name,
        apodo: w.apodo || undefined,
        monthHours: Math.round(monthHours * 100) / 100,
        accumulated: Math.round(accumulated * 100) / 100,
        totalHours: Math.round((monthHours + accumulated) * 100) / 100
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'es'));

    const [year, m] = selectedMonth.split('-').map(Number);

    return res.status(200).json({
      success: true,
      month: selectedMonth,
      monthName: `${MONTH_NAMES[m - 1]} ${year}`,
      workers: team
    });

  } catch (error) {
    console.error('Error en team-hours:', error);
    return res.status(500).json({
      error: 'Error interno',
      message: error.message || 'Error desconocido'
    });
  }
}
