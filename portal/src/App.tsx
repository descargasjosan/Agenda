/// <reference types="vite/client" />
import { useState, useCallback, useEffect } from 'react';
import { Calendar, ChevronLeft, ChevronRight, LogOut, LogIn, Clock, Wallet, PiggyBank, AlertCircle, CheckCircle2, Loader2, Fuel, Sun, Timer, Send, Info, Users, Search, ArrowDownAZ, ArrowDownWideNarrow, ArrowUpNarrowWide, MapPin, Navigation, TramFront } from 'lucide-react';
import type { WorkerSummary, FuelSummary, FuelRecord, VacationSummary, WorkerInfo, VacationRequest, TeamSummary, LocationsSummary } from './lib/types';
import ClockView from './ClockView';
import AdminApp from './AdminApp';

const AUTH_KEY = 'dj-portal-auth';

// Piloto del fichaje: solo estos DNI ven la pestaña "Fichar"
// Fichaje abierto a todos los operarios
const CLOCK_ALL_WORKERS = true;

const API_URL = import.meta.env.VITE_API_URL || '/api/worker-hours';
const FUEL_API_URL = import.meta.env.VITE_API_FUEL_URL || '/api/fuel';
const VACATIONS_API_URL = import.meta.env.VITE_API_VACATIONS_URL || '/api/vacations';
const VACATION_REQUESTS_API_URL = import.meta.env.VITE_API_VACATION_REQUESTS_URL || '/api/vacation-requests';
const TEAM_API_URL = import.meta.env.VITE_API_TEAM_HOURS_URL || '/api/team-hours';
const LOCATIONS_API_URL = import.meta.env.VITE_API_LOCATIONS_URL || '/api/locations';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

function getCurrentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function addMonths(month: string, delta: number) {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(year, m - 1 + delta, 1);
  const y = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${mm}`;
}

function formatMonthName(month: string) {
  const [year, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${year}`;
}

function formatDateEs(dateStr: string) {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function StatusBadge({ settled, settledUntil, lastDay, advance }: { settled: boolean; settledUntil?: number | null; lastDay?: number; advance: { amount: number; paid: boolean } }) {
  if (settled) {
    const partial = settledUntil != null && lastDay != null && settledUntil < lastDay;
    return (
      <div className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
        <CheckCircle2 size={14} />
        {partial ? `Liquidado hasta el ${settledUntil}` : 'Liquidado'}
      </div>
    );
  }

  if (advance.amount > 0) {
    return (
      <div className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${advance.paid ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
        <Wallet size={14} />
        {advance.paid ? 'Anticipo pagado' : 'Anticipo pendiente'}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
      <Clock size={14} />
      Pendiente de liquidar
    </div>
  );
}

function SummaryCard({ label, value, sub, color = 'blue' }: { label: string; value: string; sub?: string; color?: 'blue' | 'green' | 'amber' | 'slate' | 'red' }) {
  const colorClasses = {
    blue: 'bg-blue-50 text-blue-700 ring-blue-200',
    green: 'bg-green-50 text-green-700 ring-green-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    slate: 'bg-slate-50 text-slate-700 ring-slate-200',
    red: 'bg-red-50 text-red-700 ring-red-200'
  };

  return (
    <div className={`rounded-xl p-3 ring-1 ${colorClasses[color]}`}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {sub && <p className="mt-0.5 text-xs opacity-70">{sub}</p>}
    </div>
  );
}

function LoginForm({ onLogin, loading, error }: { onLogin: (dni: string, pin: string, remember: boolean) => void; loading: boolean; error: string | null }) {
  const [dni, setDni] = useState('');
  const [pin, setPin] = useState('');
  const [remember, setRemember] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogin(dni.trim().toUpperCase(), pin.trim(), remember);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-lg ring-1 ring-slate-200">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 text-white shadow-md">
            <Clock size={28} />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Mis Horas</h1>
          <p className="mt-1 text-sm text-slate-500">Descargas Josan</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="dni" className="mb-1.5 block text-sm font-medium text-slate-700">
              DNI
            </label>
            <input
              id="dni"
              type="text"
              inputMode="text"
              autoComplete="off"
              maxLength={12}
              value={dni}
              onChange={(e) => setDni(e.target.value)}
              placeholder="12345678A"
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-lg font-medium uppercase text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
              required
            />
          </div>

          <div>
            <label htmlFor="pin" className="mb-1.5 block text-sm font-medium text-slate-700">
              PIN
            </label>
            <input
              id="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="PIN de 6 dígitos"
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-lg font-medium text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
              required
            />
            <p className="mt-1.5 text-xs text-slate-500">
              PIN facilitado por tu supervisor. Si no lo tienes, pídeselo.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded accent-blue-600"
            />
            <span className="text-sm font-medium text-slate-600">Mantener sesión en este dispositivo</span>
          </label>

          {error && (
            <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">
              <div className="flex items-start gap-2">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !dni || !pin}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {loading ? <Loader2 size={20} className="animate-spin" /> : <LogIn size={20} />}
            {loading ? 'Cargando...' : 'Acceder'}
          </button>
        </form>
      </div>
    </div>
  );
}

function DayList({ days, pendingDays }: { days: WorkerSummary['days']; pendingDays?: Set<number> }) {
  return (
    <div className="space-y-2">
      {days.map((day) => (
        <div
          key={day.date}
          className={`flex items-center justify-between rounded-xl border p-3 ${
            day.isWeekend ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 flex-col items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <span className="text-[10px] font-medium uppercase leading-none">{day.weekday}</span>
              <span className="text-lg font-bold leading-tight">{day.day}</span>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-900">
                {new Date(`${day.date}T00:00:00`).toLocaleDateString('es-ES', {
                  day: 'numeric',
                  month: 'long'
                })}
              </p>
              {day.isWeekend && <p className="text-xs text-slate-500">Fin de semana</p>}
              {pendingDays?.has(day.day) && (
                <p className="text-xs font-medium text-amber-600">Nómina del mes siguiente</p>
              )}
            </div>
          </div>

          <div
            className={`rounded-lg px-3 py-1.5 text-sm font-bold ${
              day.color === 'blue'
                ? 'bg-blue-100 text-blue-700'
                : day.color === 'green'
                ? 'bg-green-100 text-green-700'
                : day.color === 'red'
                ? 'bg-red-100 text-red-700'
                : day.color === 'orange'
                ? 'bg-orange-100 text-orange-700'
                : day.color === 'yellow'
                ? 'bg-yellow-100 text-yellow-800'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {day.display}
          </div>
        </div>
      ))}
    </div>
  );
}

function SummaryView({
  summary,
  month,
  onMonthChange,
  onLogout,
  loading,
  error
}: {
  summary: WorkerSummary;
  month: string;
  onMonthChange: (month: string) => void;
  onLogout: () => void;
  loading: boolean;
  error: string | null;
}) {
  const [showInfo, setShowInfo] = useState(false);
  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{summary.worker.name}</h2>
              <p className="text-xs text-slate-500">{summary.worker.dni}</p>
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              <LogOut size={16} />
              Salir
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-100 p-2">
            <button
              onClick={() => onMonthChange(addMonths(month, -1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronLeft size={20} className="text-slate-700" />
            </button>

            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Calendar size={18} className="text-blue-600" />
              {summary.monthName}
            </div>

            <button
              onClick={() => onMonthChange(addMonths(month, 1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronRight size={20} className="text-slate-700" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        <div className="mb-4 flex items-center justify-between">
          <StatusBadge
            settled={summary.isSettled}
            settledUntil={summary.settledUntil}
            lastDay={summary.days.length}
            advance={summary.advance}
          />
          <button
            onClick={() => setShowInfo(true)}
            title="Cómo funciona este apartado"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-blue-600 hover:bg-blue-200 transition-colors"
          >
            <Info size={17} />
          </button>
        </div>

        {showInfo && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowInfo(false)}>
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <h3 className="mb-4 text-base font-bold text-slate-900">¿Cómo funcionan tus horas?</h3>
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <p>
                  Esta aplicación suma las horas de más y de menos que se hacen cada día y que vosotros o vuestros jefes de equipo nos comunican.
                  A final de mes, esta suma puede ser positiva o negativa.
                </p>
                <ul className="space-y-1.5 pl-4">
                  <li>• Si es <b>positiva</b> (por ejemplo, son 5h extra), se pagan en la nómina y el total se resetea a 0.</li>
                  <li>• Si es <b>negativa</b> (por ejemplo, hay un déficit de 3h), no se descuenta de la nómina. Se queda acumulada para el mes siguiente.</li>
                </ul>
                <p className="font-semibold pt-1">¿Qué representan las casillas de colores?</p>
                <ul className="space-y-1.5 pl-4">
                  <li>🔵 <b>Azul</b> — Suma de las horas del mes actual.</li>
                  <li>🟡 <b>Amarillo</b> — Suma del total de meses anteriores que no se haya liquidado.</li>
                  <li>🟢 <b>Verde</b> — Total: este mes + los meses anteriores.</li>
                </ul>
                <p>
                  A final de mes, si el valor en verde es positivo, se paga en la nómina. Si es negativo, se acumula y será el valor de la casilla amarilla con la que se empieza el mes siguiente.
                </p>
                <p className="rounded-xl bg-slate-100 p-3 text-xs text-slate-600">
                  <b>NOTA:</b> Las horas pueden tardar hasta 48h en estar actualizadas. Si pasadas 48h detectáis algún error, avisadnos para que lo revisemos.
                </p>
              </div>
              <button
                onClick={() => setShowInfo(false)}
                className="mt-5 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800"
              >
                Entendido
              </button>
            </div>
          </div>
        )}

        <div className="mb-4 grid grid-cols-2 gap-3">
          <SummaryCard label="Horas mes" value={`${summary.totals.totalHours}h`} color="blue" />
          <SummaryCard
            label="Acumulado"
            value={`${summary.accumulated}h`}
            sub={
              summary.carryIn
                ? `Meses anteriores (incluye ${summary.carryIn}h de ${summary.carryFromMonth})`
                : 'Meses anteriores'
            }
            color="amber"
          />
          <SummaryCard label="Total" value={`${summary.total}h`} color="green" />
          <SummaryCard
            label="Anticipo"
            value={summary.advance.amount > 0 ? `${summary.advance.amount}€` : '0€'}
            sub={summary.advance.amount > 0 ? (summary.advance.paid ? 'Pagado' : 'Pendiente') : undefined}
            color={summary.advance.amount > 0 ? (summary.advance.paid ? 'green' : 'red') : 'slate'}
          />
        </div>

        {(summary.pendingDays?.length ?? 0) > 0 && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-semibold text-amber-800">
              Nómina cerrada el día {summary.settledUntil}
            </p>
            <p className="mt-0.5 text-xs text-amber-700">
              Los días {summary.pendingDays!.join(', ')} ({summary.pendingHours}h) se pagan en la
              nómina de {summary.nextMonthName}.
            </p>
          </div>
        )}

        <div className="mb-3 flex items-center gap-2">
          <Clock size={18} className="text-slate-500" />
          <h3 className="text-base font-bold text-slate-800">Detalle diario</h3>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={32} className="animate-spin text-blue-600" />
          </div>
        ) : (
          <DayList days={summary.days} pendingDays={new Set(summary.pendingDays)} />
        )}
      </main>
    </div>
  );
}

function FuelRecordCard({ record }: { record: FuelRecord }) {
  const date = new Date(`${record.date}T00:00:00`);
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 flex-col items-center justify-center rounded-lg bg-slate-100 text-slate-700">
          <span className="text-[10px] font-medium uppercase leading-none">{date.toLocaleDateString('es-ES', { weekday: 'short' })}</span>
          <span className="text-lg font-bold leading-tight">{date.getDate()}</span>
        </div>
        <div>
          <p className="text-sm font-medium text-slate-900">
            {date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}
          </p>
        </div>
      </div>

      <div className="text-right">
        <p className="text-sm font-bold text-slate-900">
          {record.liters != null ? `${record.liters.toFixed(2)} L` : '-'}
        </p>
        <p className="text-sm font-bold text-blue-700">{record.cost.toFixed(2)} €</p>
      </div>
    </div>
  );
}

function FuelView({
  dni,
  pin,
  worker,
  onLogout
}: {
  dni: string;
  pin: string;
  worker: WorkerInfo;
  onLogout: () => void;
}) {
  const today = new Date().toISOString().split('T')[0];
  const yearStart = `${new Date().getFullYear()}-01-01`;

  const [startDate, setStartDate] = useState(yearStart);
  const [endDate, setEndDate] = useState(today);
  const [records, setRecords] = useState<FuelRecord[]>([]);
  const [totals, setTotals] = useState({ count: 0, liters: 0, cost: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchFuel = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(FUEL_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          dni,
          pin,
          startDate,
          endDate
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Error al consultar repostajes');
      }

      const fuel = data as FuelSummary;
      setRecords(fuel.records || []);
      setTotals(fuel.totals || { count: 0, liters: 0, cost: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setLoading(false);
    }
  }, [dni, pin, startDate, endDate]);

  useEffect(() => {
    fetchFuel();
  }, [fetchFuel]);

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{worker.name}</h2>
              <p className="text-xs text-slate-500">{worker.dni}</p>
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              <LogOut size={16} />
              Salir
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fuel-start" className="mb-1 block text-xs font-medium text-slate-600">
                Desde
              </label>
              <input
                id="fuel-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
              />
            </div>
            <div>
              <label htmlFor="fuel-end" className="mb-1 block text-xs font-medium text-slate-600">
                Hasta
              </label>
              <input
                id="fuel-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
              />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {error && (
          <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}

        <div className="mb-4 grid grid-cols-3 gap-3">
          <SummaryCard label="Repostajes" value={String(totals.count)} color="blue" />
          <SummaryCard label="Litros" value={totals.liters.toFixed(2)} color="amber" />
          <SummaryCard label="Coste" value={`${totals.cost.toFixed(2)}€`} color="green" />
        </div>

        <div className="mb-3 flex items-center gap-2">
          <Fuel size={18} className="text-amber-600" />
          <h3 className="text-base font-bold text-amber-900">Repostajes</h3>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={32} className="animate-spin text-blue-600" />
          </div>
        ) : (
          <div className="space-y-2">
            {records.map((record) => (
              <FuelRecordCard key={record.id} record={record} />
            ))}
            {records.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-500">
                No hay repostajes en este rango de fechas.
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function LocationsView({
  dni,
  pin,
  worker,
  onLogout
}: {
  dni: string;
  pin: string;
  worker: WorkerInfo;
  onLogout: () => void;
}) {
  const [data, setData] = useState<LocationsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const fetchLocations = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(LOCATIONS_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ dni, pin })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || result.error || 'Error al consultar ubicaciones');
      }

      setData(result as LocationsSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [dni, pin]);

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredClients = (data?.locations || [])
    .map(client => ({
      ...client,
      centers: client.centers.filter(center => {
        if (!normalizedSearch) return true;
        return (
          client.clientName.toLowerCase().includes(normalizedSearch) ||
          center.centerName.toLowerCase().includes(normalizedSearch) ||
          (center.address && center.address.toLowerCase().includes(normalizedSearch))
        );
      })
    }))
    .filter(client => client.centers.length > 0);

  const mapsUrl = (address: string, centerName: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${address} (${centerName})`)}`;

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{worker.name}</h2>
              <p className="text-xs text-slate-500">{worker.dni}</p>
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              <LogOut size={16} />
              Salir
            </button>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-slate-100 p-2">
            <MapPin size={18} className="text-teal-600" />
            <span className="text-sm font-bold text-slate-900">Ubicaciones de sedes</span>
          </div>

          <div className="relative mt-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar cliente, sede o dirección…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm font-medium text-slate-700 placeholder:text-slate-400 focus:border-teal-400 focus:outline-none"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 border border-red-100 p-3 text-xs font-semibold text-red-700">
            <AlertCircle size={16} />
            {error}
          </div>
        )}

        {loading && !data && (
          <div className="flex items-center justify-center gap-2 py-12 text-slate-500">
            <Loader2 size={20} className="animate-spin" />
            <span className="text-sm font-medium">Cargando ubicaciones…</span>
          </div>
        )}

        {data && filteredClients.length === 0 && !loading && (
          <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center">
            <MapPin size={28} className="mx-auto text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-500">No hay sedes que coincidan con la búsqueda</p>
          </div>
        )}

        <div className="space-y-4">
          {filteredClients.map(client => (
            <section key={client.clientId} className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200">
                <h3 className="text-xs font-black uppercase tracking-wide text-slate-700">{client.clientName}</h3>
              </div>
              <div className="divide-y divide-slate-100">
                {client.centers.map(center => (
                  <div key={center.centerId} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900">{center.centerName}</span>
                          {center.publicTransport && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] font-bold text-sky-700"
                              title={center.transportType || 'Accesible en transporte público'}
                            >
                              <TramFront size={10} />
                              {center.transportType || 'T. público'}
                            </span>
                          )}
                        </div>
                        {center.address ? (
                          <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{center.address}</p>
                        ) : (
                          <p className="mt-0.5 text-xs italic text-slate-400">Sin dirección registrada</p>
                        )}
                        {center.observations && (
                          <p className="mt-1 text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2 py-1 inline-block">{center.observations}</p>
                        )}
                      </div>
                      {center.address && (
                        <a
                          href={mapsUrl(center.address, center.centerName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 flex flex-col items-center gap-1 rounded-xl bg-teal-600 px-3 py-2 text-white shadow-sm hover:bg-teal-700 active:scale-95 transition"
                        >
                          <Navigation size={18} />
                          <span className="text-[9px] font-black uppercase tracking-wide">Ir</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

function TeamView({
  dni,
  pin,
  worker,
  onLogout
}: {
  dni: string;
  pin: string;
  worker: WorkerInfo;
  onLogout: () => void;
}) {
  const [month, setMonth] = useState(getCurrentMonth());
  const [team, setTeam] = useState<TeamSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'hours'>('name');
  const [hoursDesc, setHoursDesc] = useState(true);

  const fetchTeam = useCallback(async (currentMonth: string) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(TEAM_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ dni, pin, month: currentMonth })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Error al consultar el equipo');
      }

      setTeam(data as TeamSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
      setTeam(null);
    } finally {
      setLoading(false);
    }
  }, [dni, pin]);

  useEffect(() => {
    fetchTeam(month);
  }, [fetchTeam, month]);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredWorkers = (team?.workers || []).filter(w => {
    if (!normalizedSearch) return true;
    return (
      w.name.toLowerCase().includes(normalizedSearch) ||
      (w.apodo && w.apodo.toLowerCase().includes(normalizedSearch)) ||
      w.code.toLowerCase().includes(normalizedSearch)
    );
  });
  const sortedWorkers = [...filteredWorkers].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name, 'es');
    return hoursDesc ? b.totalHours - a.totalHours : a.totalHours - b.totalHours;
  });

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{worker.name}</h2>
              <p className="text-xs text-slate-500">{worker.dni}</p>
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              <LogOut size={16} />
              Salir
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-100 p-2">
            <button
              onClick={() => setMonth(addMonths(month, -1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronLeft size={20} className="text-slate-700" />
            </button>

            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Users size={18} className="text-violet-600" />
              {team ? team.monthName : formatMonthName(month)}
            </div>

            <button
              onClick={() => setMonth(addMonths(month, 1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronRight size={20} className="text-slate-700" />
            </button>
          </div>

          <div className="relative mt-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por nombre, apodo o código…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm font-medium text-slate-700 placeholder:text-slate-400 focus:border-violet-400 focus:outline-none"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        {loading && !team && (
          <div className="flex items-center justify-center py-12 text-slate-500">
            <Loader2 size={24} className="animate-spin" />
          </div>
        )}

        {team && (
          <>
          <div className="mb-3 flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Ordenar:</span>
            <button
              onClick={() => setSortBy('name')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                sortBy === 'name'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ArrowDownAZ size={14} />
              Nombre
            </button>
            <button
              onClick={() => sortBy === 'hours' ? setHoursDesc(!hoursDesc) : setSortBy('hours')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                sortBy === 'hours'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {sortBy === 'hours' && !hoursDesc ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />}
              Horas
            </button>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            {sortedWorkers.map((w, i) => (
              <div
                key={w.workerId}
                className={`flex items-center justify-between px-4 py-3 ${i !== 0 ? 'border-t border-slate-100' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-9 text-xs font-bold text-slate-400">{w.code}</span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{w.name}</p>
                    {w.apodo && <p className="text-xs text-slate-500">{w.apodo}</p>}
                  </div>
                </div>
                <div className="text-right">
                  <span className={`block text-sm font-black ${w.totalHours >= 0 ? 'text-blue-600' : 'text-red-600'}`}>
                    {w.totalHours > 0 ? '+' : ''}{w.totalHours}h
                  </span>
                  {w.accumulated !== 0 && (
                    <span className="block text-[10px] font-medium text-slate-400">
                      mes {w.monthHours > 0 ? '+' : ''}{w.monthHours}h
                    </span>
                  )}
                </div>
              </div>
            ))}
            {sortedWorkers.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-500">
                {normalizedSearch ? 'Ningún operario coincide con la búsqueda.' : 'No hay operarios.'}
              </p>
            )}
          </div>
          </>
        )}
      </main>
    </div>
  );
}

function VacationsView({
  dni,
  pin,
  worker,
  onLogout
}: {
  dni: string;
  pin: string;
  worker: WorkerInfo;
  onLogout: () => void;
}) {
  const [month, setMonth] = useState(getCurrentMonth());
  const [data, setData] = useState<VacationSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchVacations = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(VACATIONS_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          dni,
          pin,
          month
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || result.error || 'Error al consultar vacaciones');
      }

      setData(result as VacationSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [dni, pin, month]);

  useEffect(() => {
    fetchVacations();
  }, [fetchVacations]);

  // ── Solicitudes de vacaciones ──
  const [requests, setRequests] = useState<VacationRequest[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [reqStart, setReqStart] = useState('');
  const [reqEnd, setReqEnd] = useState('');
  const [reqNote, setReqNote] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqMsg, setReqMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fetchRequests = useCallback(async () => {
    try {
      const res = await fetch(VACATION_REQUESTS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list', dni, pin })
      });
      const result = await res.json();
      if (res.ok) setRequests(result.requests || []);
    } catch { /* silencioso: el listado es secundario */ }
  }, [dni, pin]);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  // Validación en vivo contra el servidor: días descontando festivos y
  // normativa de "hasta el día anterior al siguiente laborable".
  const [reqCheck, setReqCheck] = useState<{ days: number; blockMsg: string | null } | null>(null);
  useEffect(() => {
    setReqCheck(null);
    if (!reqStart || !reqEnd || reqEnd < reqStart) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(VACATION_REQUESTS_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'validate', dni, pin, startDate: reqStart, endDate: reqEnd })
        });
        const result = await res.json();
        if (res.ok) setReqCheck({ days: result.days, blockMsg: null });
        else setReqCheck({ days: 0, blockMsg: result.message || result.error || 'Fechas no válidas' });
      } catch { /* silencioso: el envío vuelve a validar */ }
    }, 400);
    return () => clearTimeout(t);
  }, [reqStart, reqEnd, dni, pin]);

  const reqDays = reqCheck && !reqCheck.blockMsg ? reqCheck.days : (
    reqStart && reqEnd && reqEnd >= reqStart
      ? Math.floor((Date.parse(reqEnd) - Date.parse(reqStart)) / 86400000) + 1
      : 0
  );

  // Mínimo una semana de antelación (fecha de Madrid)
  const minReqStart = new Date(Date.now() + 7 * 86400000)
    .toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });

  const submitRequest = async () => {
    if (!reqStart || !reqEnd || reqDays <= 0 || reqBusy) return;
    if (reqCheck?.blockMsg) return;
    if (reqStart < minReqStart) {
      setReqMsg({ ok: false, text: 'No se pueden solicitar vacaciones con menos de una semana de antelación. Comunícalo directamente al Whatsapp de la oficina' });
      return;
    }
    setReqBusy(true);
    setReqMsg(null);
    try {
      const res = await fetch(VACATION_REQUESTS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', dni, pin, startDate: reqStart, endDate: reqEnd, note: reqNote })
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || result.error || 'Error al enviar la solicitud');
      setReqMsg({ ok: true, text: 'Solicitud enviada. Te avisaremos cuando se resuelva.' });
      setShowForm(false);
      setReqStart(''); setReqEnd(''); setReqNote('');
      fetchRequests();
    } catch (e) {
      setReqMsg({ ok: false, text: e instanceof Error ? e.message : 'Error desconocido' });
    } finally {
      setReqBusy(false);
    }
  };

  const cancelRequest = async (requestId: string) => {
    if (reqBusy) return;
    setReqBusy(true);
    try {
      const res = await fetch(VACATION_REQUESTS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', dni, pin, requestId })
      });
      if (res.ok) fetchRequests();
    } finally {
      setReqBusy(false);
    }
  };

  const statusStyle: Record<string, string> = {
    pending: 'bg-amber-100 text-amber-700',
    approved: 'bg-green-100 text-green-700',
    rejected: 'bg-red-100 text-red-700',
    cancelled: 'bg-slate-100 text-slate-500'
  };
  const statusLabel: Record<string, string> = {
    pending: 'Pendiente',
    approved: 'Aprobada',
    rejected: 'Rechazada',
    cancelled: 'Cancelada'
  };

  const [year, monthNum] = month.split('-').map(Number);
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const firstWeekday = new Date(year, monthNum - 1, 1).getDay();
  const mondayOffset = (firstWeekday + 6) % 7;
  const today = new Date().toISOString().slice(0, 10);
  const vacationSet = new Set(data?.vacationDays || []);
  const holidaySet = new Set(data?.holidays || []);

  const days: { day: number; date: string; isWeekend: boolean }[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = String(d).padStart(2, '0');
    const date = `${month}-${dayStr}`;
    const weekday = new Date(year, monthNum - 1, d).getDay();
    days.push({ day: d, date, isWeekend: weekday === 0 || weekday === 6 });
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{worker.name}</h2>
              <p className="text-xs text-slate-500">{worker.dni}</p>
            </div>
            <button
              onClick={onLogout}
              className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
            >
              <LogOut size={16} />
              Salir
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-100 p-2">
            <button
              onClick={() => setMonth(addMonths(month, -1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronLeft size={20} className="text-slate-700" />
            </button>

            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Calendar size={18} className="text-amber-500" />
              {formatMonthName(month)}
            </div>

            <button
              onClick={() => setMonth(addMonths(month, 1))}
              disabled={loading}
              className="rounded-lg bg-white p-2 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronRight size={20} className="text-slate-700" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-4">
        {error && (
          <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}

        {data && (
          <div className="mb-4 grid grid-cols-3 gap-3">
            <SummaryCard
              label="Derecho"
              value={String(data.annualTotal)}
              sub={`${data.totalDays} + ${data.carryOver} arr.`}
              color="green"
            />
            <SummaryCard label="Marcados" value={String(data.taken)} color="amber" />
            <SummaryCard label="Restantes" value={String(data.remaining)} color="blue" />
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={32} className="animate-spin text-amber-500" />
          </div>
        ) : data ? (
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="mb-3 grid grid-cols-7 gap-1 text-center">
              {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((label) => (
                <div key={label} className="text-xs font-bold text-slate-500">
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: mondayOffset }).map((_, i) => (
                <div key={`empty-${i}`} />
              ))}

              {days.map(({ day, date, isWeekend }) => {
                const isVacation = vacationSet.has(date);
                const isHoliday = holidaySet.has(date);
                const isToday = date === today;

                return (
                  <div
                    key={date}
                    className={`flex aspect-square items-center justify-center rounded-lg text-sm font-semibold transition ${
                      isVacation
                        ? 'bg-green-500 text-white'
                        : isHoliday
                        ? 'bg-red-50 text-red-500 font-black'
                        : isWeekend
                        ? 'text-slate-400'
                        : 'text-slate-700'
                    } ${isToday ? 'ring-2 ring-amber-500 ring-offset-1' : ''}`}
                  >
                    {day}
                  </div>
                );
              })}
            </div>

            {data.vacationDays.length === 0 && (
              <p className="mt-4 text-center text-sm text-slate-500">
                No hay días de vacaciones en {formatMonthName(month)}.
              </p>
            )}
          </div>
        ) : null}

        {/* ── Solicitudes de vacaciones ── */}
        <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Mis solicitudes</h3>
            <button
              onClick={() => setShowForm(v => !v)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
            >
              {showForm ? 'Cerrar' : '+ Solicitar'}
            </button>
          </div>

          {reqMsg && (
            <div className={`mt-3 rounded-xl p-3 text-sm ring-1 ${reqMsg.ok ? 'bg-green-50 text-green-700 ring-green-200' : 'bg-red-50 text-red-700 ring-red-200'}`}>
              {reqMsg.text}
            </div>
          )}

          {showForm && (
            <div className="mt-3 rounded-xl bg-slate-50 p-3 space-y-3 ring-1 ring-slate-200">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Desde</label>
                  <input
                    type="date"
                    value={reqStart}
                    min={minReqStart}
                    onChange={e => setReqStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Hasta</label>
                  <input
                    type="date"
                    value={reqEnd}
                    min={reqStart || undefined}
                    onChange={e => setReqEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Las solicitudes deben hacerse con al menos una semana de antelación. Para fechas más cercanas, comunícalo al Whatsapp de la oficina.
              </p>
              <input
                type="text"
                value={reqNote}
                onChange={e => setReqNote(e.target.value)}
                maxLength={300}
                placeholder="Comentario (opcional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {reqCheck?.blockMsg && (
                <div className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700 ring-1 ring-red-200">
                  {reqCheck.blockMsg}
                </div>
              )}
              {reqDays > 0 && !reqCheck?.blockMsg && (
                <p className="text-xs text-slate-600">
                  Esta solicitud consume <span className="font-bold">{reqDays} día{reqDays !== 1 ? 's' : ''}</span> naturales (los festivos no cuentan)
                  {data ? ` — te quedarían ${data.remaining - reqDays}` : ''}
                </p>
              )}
              <button
                onClick={submitRequest}
                disabled={reqDays <= 0 || reqBusy || Boolean(reqCheck?.blockMsg)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition"
              >
                {reqBusy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                Enviar solicitud
              </button>
            </div>
          )}

          {requests.length > 0 && (
            <div className="mt-3 space-y-2">
              {requests.map(r => (
                <div key={r.id} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">
                        {r.startDate === r.endDate
                          ? formatDateEs(r.startDate)
                          : `${formatDateEs(r.startDate)} → ${formatDateEs(r.endDate)}`}
                      </p>
                      <p className="text-xs text-slate-500">
                        {r.days} día{r.days !== 1 ? 's' : ''}
                        {r.note ? ` · ${r.note}` : ''}
                      </p>
                      {r.status === 'rejected' && r.adminNote && (
                        <p className="mt-1 text-xs text-red-600">Motivo: {r.adminNote}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusStyle[r.status] || statusStyle.pending}`}>
                        {statusLabel[r.status] || r.status}
                      </span>
                      {r.status === 'pending' && (
                        <button
                          onClick={() => cancelRequest(r.id)}
                          disabled={reqBusy}
                          className="text-xs font-bold text-red-600 hover:text-red-700 disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

type PortalTab = 'clock' | 'hours' | 'fuel' | 'vacations' | 'team' | 'locations';

function BottomNav({
  activeTab,
  onChange,
  showClock,
  hideVacations,
  hideFuel,
  hideTeam,
  hideLocations
}: {
  activeTab: PortalTab;
  onChange: (tab: PortalTab) => void;
  showClock: boolean;
  hideVacations?: boolean;
  hideFuel?: boolean;
  hideTeam?: boolean;
  hideLocations?: boolean;
}) {
  const allTabs = [
    { id: 'clock', label: 'Fichar', icon: Timer, color: 'rose' },
    { id: 'hours', label: 'Horas', icon: Clock, color: 'blue' },
    { id: 'fuel', label: 'Gasoil', icon: Fuel, color: 'amber' },
    { id: 'vacations', label: 'Vacaciones', icon: Sun, color: 'emerald' },
    { id: 'team', label: 'Equipo', icon: Users, color: 'violet' },
    { id: 'locations', label: 'Sedes', icon: MapPin, color: 'teal' }
  ] as const;

  const tabs = (showClock ? allTabs : allTabs.filter(t => t.id !== 'clock'))
    .filter(t => !(hideVacations && t.id === 'vacations'))
    .filter(t => !(hideFuel && t.id === 'fuel'))
    .filter(t => !(hideTeam && t.id === 'team'))
    .filter(t => !(hideLocations && t.id === 'locations'));

  const colorMap: Record<typeof tabs[number]['color'], { active: string; inactive: string; activeIcon: string; inactiveIcon: string }> = {
    rose: { active: 'bg-rose-600 text-white shadow-md shadow-rose-200', inactive: 'text-rose-600 hover:bg-rose-50', activeIcon: 'text-white', inactiveIcon: 'text-rose-500' },
    blue: { active: 'bg-blue-600 text-white shadow-md shadow-blue-200', inactive: 'text-blue-600 hover:bg-blue-50', activeIcon: 'text-white', inactiveIcon: 'text-blue-500' },
    amber: { active: 'bg-amber-600 text-white shadow-md shadow-amber-200', inactive: 'text-amber-600 hover:bg-amber-50', activeIcon: 'text-white', inactiveIcon: 'text-amber-500' },
    emerald: { active: 'bg-emerald-600 text-white shadow-md shadow-emerald-200', inactive: 'text-emerald-600 hover:bg-emerald-50', activeIcon: 'text-white', inactiveIcon: 'text-emerald-500' },
    violet: { active: 'bg-violet-600 text-white shadow-md shadow-violet-200', inactive: 'text-violet-600 hover:bg-violet-50', activeIcon: 'text-white', inactiveIcon: 'text-violet-500' },
    teal: { active: 'bg-teal-600 text-white shadow-md shadow-teal-200', inactive: 'text-teal-600 hover:bg-teal-50', activeIcon: 'text-white', inactiveIcon: 'text-teal-500' }
  };

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200 bg-white px-2 pb-3 pt-2 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
      <div className="mx-auto flex max-w-md items-stretch">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const colors = colorMap[tab.color];
          return (
            <button
              key={tab.id}
              onClick={() => onChange(tab.id)}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-[10px] font-black transition ${
                isActive ? colors.active : colors.inactive
              }`}
            >
              <Icon size={20} className={isActive ? colors.activeIcon : colors.inactiveIcon} />
              <span className="w-full truncate text-center leading-tight">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default function App() {
  const [isAdmin, setIsAdmin] = useState(
    () => window.location.pathname.startsWith('/admin') || window.location.hash === '#admin'
  );

  useEffect(() => {
    const onHash = () => setIsAdmin(window.location.pathname.startsWith('/admin') || window.location.hash === '#admin');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [view, setView] = useState<'login' | 'summary'>('login');
  const [activeTab, setActiveTab] = useState<PortalTab>('clock');
  const [dni, setDni] = useState('');
  const [pin, setPin] = useState('');
  const [month, setMonth] = useState(getCurrentMonth());
  const [summary, setSummary] = useState<WorkerSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = useCallback(async (currentDni: string, currentPin: string, currentMonth: string) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          dni: currentDni,
          pin: currentPin,
          month: currentMonth
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Error al consultar');
      }

      setSummary(data as WorkerSummary);
      setView('summary');
      setActiveTab('clock');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLogin = useCallback(async (newDni: string, newPin: string, remember: boolean) => {
    setDni(newDni);
    setPin(newPin);
    if (remember) {
      localStorage.setItem(AUTH_KEY, JSON.stringify({ dni: newDni, pin: newPin }));
    }
    await fetchSummary(newDni, newPin, month);
  }, [month, fetchSummary]);

  // Auto-login si el operario marcó "mantener sesión"
  useEffect(() => {
    if (isAdmin) return;
    try {
      const saved = localStorage.getItem(AUTH_KEY);
      if (saved) {
        const { dni: sd, pin: sp } = JSON.parse(saved);
        if (sd && sp) {
          setDni(sd);
          setPin(sp);
          fetchSummary(sd, sp, getCurrentMonth());
        }
      }
    } catch { /* credenciales corruptas: pedir login */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const handleMonthChange = useCallback(async (newMonth: string) => {
    setMonth(newMonth);
    if (dni && pin) {
      await fetchSummary(dni, pin, newMonth);
    }
  }, [dni, pin, fetchSummary]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem(AUTH_KEY);
    setDni('');
    setPin('');
    setSummary(null);
    setActiveTab('clock');
    setView('login');
    setError(null);
  }, []);

  if (isAdmin) {
    return <AdminApp />;
  }

  if (view === 'login' || !summary) {
    return <LoginForm onLogin={handleLogin} loading={loading} error={error} />;
  }

  const canClock = CLOCK_ALL_WORKERS;
  // Los fijos discontinuos no tienen derecho a vacaciones: se oculta la pestaña
  const hideVacations = summary.worker.contractType === 'Fijo Discontinuo';
  // Sin coche asignado -> sin apartado de combustible
  const hideFuel = !summary.worker.hasVehicle;
  // Solo jefes de equipo ven las horas de todos los operarios
  const hideTeam = !summary.worker.isTeamLead;
  // Las sedes solo interesan a quien se desplaza en coche
  const hideLocations = !summary.worker.hasVehicle;
  const requestedTab = canClock ? activeTab : 'hours';
  const tab = (hideVacations && requestedTab === 'vacations') || (hideFuel && requestedTab === 'fuel') || (hideTeam && requestedTab === 'team') || (hideLocations && requestedTab === 'locations')
    ? 'hours' : requestedTab;

  return (
    <div className="relative min-h-screen bg-slate-50">
      {tab === 'clock' && (
        <ClockView dni={dni} pin={pin} worker={summary.worker} onLogout={handleLogout} />
      )}
      {tab === 'hours' && (
        <SummaryView
          summary={summary}
          month={month}
          onMonthChange={handleMonthChange}
          onLogout={handleLogout}
          loading={loading}
          error={error}
        />
      )}
      {tab === 'fuel' && (
        <FuelView dni={dni} pin={pin} worker={summary.worker} onLogout={handleLogout} />
      )}
      {tab === 'vacations' && (
        <VacationsView dni={dni} pin={pin} worker={summary.worker} onLogout={handleLogout} />
      )}
      {tab === 'team' && (
        <TeamView dni={dni} pin={pin} worker={summary.worker} onLogout={handleLogout} />
      )}
      {tab === 'locations' && (
        <LocationsView dni={dni} pin={pin} worker={summary.worker} onLogout={handleLogout} />
      )}
      <BottomNav activeTab={tab} onChange={setActiveTab} showClock={canClock} hideVacations={hideVacations} hideFuel={hideFuel} hideTeam={hideTeam} hideLocations={hideLocations} />
    </div>
  );
}
