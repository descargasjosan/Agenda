import { createClient } from '@supabase/supabase-js';
import { parseJsonBody } from './_body.js';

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
    const { dni, pin } = body || {};

    if (!dni || !pin) {
      return res.status(400).json({
        error: 'Faltan datos',
        message: 'Debes introducir DNI y PIN'
      });
    }

    const normalizedDni = dni.trim().toUpperCase();
    const supabase = getSupabaseClient();

    // Cualquier operario autenticado puede ver las ubicaciones
    const { data: workerRows, error: workerError } = await supabase
      .from('workers')
      .select('id, data')
      .ilike('data->>dni', normalizedDni)
      .limit(1);

    if (workerError) {
      console.error('Error buscando operario:', workerError);
      return res.status(500).json({ error: 'Error interno' });
    }

    const worker = workerRows && workerRows.length > 0
      ? { ...workerRows[0].data, id: workerRows[0].id }
      : null;

    if (!worker || worker.isArchived || !verifyPin(worker, String(pin))) {
      return res.status(401).json({
        error: 'Acceso denegado',
        message: 'DNI o PIN incorrectos'
      });
    }

    const { data: clientRows, error: clientsError } = await supabase
      .from('clients')
      .select('id, data');

    if (clientsError) {
      console.error('Error cargando clientes:', clientsError);
      return res.status(500).json({ error: 'Error interno' });
    }

    const locations = (clientRows || [])
      .map(r => r.data)
      .filter(c => c && !c.isArchived)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'))
      .map(c => ({
        clientId: c.id,
        clientName: c.name,
        centers: (c.centers || [])
          .filter(ct => ct && ct.name)
          .map(ct => ({
            centerId: ct.id,
            centerName: ct.name,
            address: (ct.address || '').trim() || null,
            publicTransport: Boolean(ct.publicTransport),
            transportType: ct.transportType || null,
            observations: ct.observations || null
          }))
      }))
      .filter(c => c.centers.length > 0);

    return res.status(200).json({
      success: true,
      locations
    });

  } catch (error) {
    console.error('Error en locations:', error);
    return res.status(500).json({
      error: 'Error interno',
      message: error.message || 'Error desconocido'
    });
  }
}
