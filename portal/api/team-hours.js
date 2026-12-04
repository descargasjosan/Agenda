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

    // Registros de control del mes solicitado
    const { data: controlRows, error: controlsError } = await supabase
      .from('worker_control_data')
      .select('data')
      .eq('data->>month', selectedMonth);

    if (controlsError) {
      console.error('Error cargando controles:', controlsError);
      return res.status(500).json({ error: 'Error interno' });
    }

    // Sumar valores numéricos por operario (mismo criterio que "Mis horas":
    // solo números; se ignoran liquidaciones, anticipos y estados F/B/R/V/D)
    const totalsByWorker = {};
    for (const row of controlRows || []) {
      const control = row.data;
      if (!control || !control.worker_id) continue;
      if (control.id === `${control.worker_id}-${selectedMonth}-settled`) continue;
      if (control.id === `${control.worker_id}-${selectedMonth}-advance`) continue;
      const num = parseFloat(control.value);
      if (isNaN(num)) continue;
      totalsByWorker[control.worker_id] = (totalsByWorker[control.worker_id] || 0) + num;
    }

    const team = workers
      .map(w => ({
        workerId: w.id,
        code: w.code || '',
        name: w.name,
        apodo: w.apodo || undefined,
        totalHours: Math.round((totalsByWorker[w.id] || 0) * 100) / 100
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));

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
