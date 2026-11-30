// Festivos: mismos criterios que la app principal (src/lib/utils.ts → isHoliday).
// Recurrentes (cada año) + fechas movibles (Semana Santa) + tabla custom_holidays.

const RECURRING = {
  '01-01': 'Año Nuevo',
  '01-06': 'Reyes Magos',
  '05-01': 'Día del Trabajo',
  '08-15': 'Asunción de la Virgen',
  '10-12': 'Fiesta Nacional',
  '11-01': 'Todos los Santos',
  '12-06': 'Constitución Española',
  '12-08': 'Inmaculada Concepción',
  '12-25': 'Navidad',
  '01-22': 'San Vicente Mártir',
  '03-19': 'San José (Fallas)',
  '10-09': 'Día de la Comunitat Valenciana'
};

// Fechas movibles (no recurrentes): espejo de HOLIDAYS en src/lib/constants.ts
const EXTRA = new Set([
  '2025-04-18', // Viernes Santo
  '2025-04-21', // Lunes de Pascua (S.V. Ferrer)
  '2026-04-03', // Viernes Santo
  '2026-04-06', // Lunes de Pascua (S.V. Ferrer)
  '2027-03-26', // Viernes Santo
  '2027-03-29'  // Lunes de Pascua (S.V. Ferrer)
]);

export function addDaysIso(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export async function getCustomHolidayDates(supabase) {
  try {
    const { data } = await supabase.from('custom_holidays').select('id, data');
    return new Set((data || []).map(r => r.data?.date || r.id).filter(Boolean));
  } catch {
    return new Set();
  }
}

export function isHolidayDate(dateStr, customSet = new Set()) {
  if (customSet.has(dateStr) || EXTRA.has(dateStr)) return true;
  return Boolean(RECURRING[dateStr.slice(5)]);
}

export function isNonWorkingDay(dateStr, customSet = new Set()) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 || wd === 6 || isHolidayDate(dateStr, customSet);
}

// Días naturales del rango menos los festivos (sábados y domingos cuentan).
export function countVacationDays(startDate, endDate, customSet = new Set()) {
  let n = 0;
  for (let d = startDate, guard = 0; d <= endDate && guard < 400; d = addDaysIso(d, 1), guard++) {
    if (!isHolidayDate(d, customSet)) n++;
  }
  return n;
}

// Normativa: la solicitud debe terminar el día anterior al siguiente día
// laborable. Si tras la fecha de fin hay días no laborables (finde/festivo),
// la solicitud debe cubrirlos. coveredRanges = vacaciones ya aprobadas o
// solicitadas del operario: si el bloque continúa con ellas, la norma se
// cumple por la unión y no hay que extender sobre ellas.
export function requiredRequestEnd(endDate, customSet = new Set(), coveredRanges = []) {
  let cursor = addDaysIso(endDate, 1);
  let required = endDate;
  for (let guard = 0; guard < 370; guard++) {
    const covering = coveredRanges.find(r => cursor >= r.start && cursor <= r.end);
    if (covering) { cursor = addDaysIso(covering.end, 1); continue; }
    if (!isNonWorkingDay(cursor, customSet)) break;
    required = cursor;
    cursor = addDaysIso(cursor, 1);
  }
  return required;
}
