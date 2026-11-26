import { useState, useCallback, useEffect } from 'react';
import {
  Activity, CalendarDays, FileDown, LogOut, RefreshCw, Plus, Pencil, Ban,
  AlertCircle, AlertTriangle, Loader2, Lock, Mail, ArrowRight, Clock, ShieldCheck, Settings, MapPin, Bell, BellOff, ChevronLeft, ChevronRight, X, CheckCircle2
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';

const AUTH_API_URL = import.meta.env.VITE_API_ADMIN_AUTH_URL || '/api/admin-auth';
const ADMIN_API_URL = import.meta.env.VITE_API_ADMIN_CLOCK_URL || '/api/admin-clock';
const EMAIL_API_URL = import.meta.env.VITE_API_EMAIL_ALERTS_URL || '/api/email-alerts';
const PUSH_API_URL = import.meta.env.VITE_API_PUSH_URL || '/api/push';
const TOKEN_KEY = 'dj-portal-admin-token';
const REFRESH_KEY = 'dj-portal-admin-refresh';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// ---------- Helpers locales (réplicas de _shared.js, para aplicar eventos sin refetch) ----------
const MADRID_TZ = 'Europe/Madrid';
const CLOCK_LABELS_LOCAL: Record<string, string> = {
  in: 'Entrada', out: 'Salida', pause_start: 'Inicio pausa', pause_end: 'Fin pausa', void: 'Anulado'
};
const madridDateStrLocal = (d: Date = new Date()) =>
  d.toLocaleDateString('en-CA', { timeZone: MADRID_TZ });
const madridTimeStrLocal = (ts: string | Date) =>
  new Date(ts).toLocaleTimeString('es-ES', { timeZone: MADRID_TZ, hour: '2-digit', minute: '2-digit' });
const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fmtWhen = (ts?: string) => ts
  ? new Date(ts).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '';
const madridNowMinutes = () => minutesOf(madridTimeStrLocal(new Date()));

const serializeLogLocal = (l: any): AdminLog => ({
  id: l.id,
  workerId: l.worker_id,
  type: l.type,
  label: CLOCK_LABELS_LOCAL[l.type] || l.type,
  ts: l.ts,
  time: madridTimeStrLocal(l.ts),
  date: madridDateStrLocal(new Date(l.ts)),
  source: l.source,
  correctsId: l.corrects_id ?? null,
  correctionReason: l.correction_reason ?? null,
  createdBy: l.created_by ?? null,
  lat: l.lat ?? null,
  lng: l.lng ?? null,
  accuracy: l.accuracy ?? null,
  createdAt: l.created_at
});

const applyLogFlags = (logs: AdminLog[]) => {
  const voided = new Set(logs.filter(l => l.type === 'void' && l.correctsId).map(l => l.correctsId));
  const superseded = new Set(
    logs.filter(l => l.correctsId && l.type !== 'void' && !voided.has(l.id)).map(l => l.correctsId)
  );
  return logs.map(l => ({ ...l, superseded: superseded.has(l.id), voided: voided.has(l.id) }));
};

const isEffective = (l: AdminLog) => !l.superseded && !l.voided && l.type !== 'void';

const lastStateLocal = (logs: AdminLog[]): OverviewWorker['state'] => {
  const eff = logs.filter(isEffective);
  const last = eff[eff.length - 1];
  if (!last) return 'none';
  if (last.type === 'pause_start') return 'paused';
  if (last.type === 'out') return 'out';
  return 'in';
};

const jobWorkerStartLocal = (d: any, wid: string): string | null => {
  const groupTimes = (d?.reinforcementGroups || [])
    .filter((g: any) => (g.workerIds || []).includes(wid))
    .map((g: any) => g.startTime)
    .filter(Boolean)
    .sort();
  if (groupTimes.length) return groupTimes[0];
  if (!(d?.assignedWorkerIds || []).includes(wid)) return null;
  return (d.workerTimes && d.workerTimes[wid]) || d.startTime || null;
};

// Una tarea es "cita de oficina" si el cliente es la oficina o el tipo lo indica
const isOfficeJobLocal = (d: any, officeClientIds: string[]) =>
  d?.type === 'Oficina' || d?.customName === 'OFICINA' || officeClientIds.includes(d?.clientId);

// Primera hora de inicio del operario entre las tareas (no canceladas) del día indicado.
// Las citas de oficina no cuentan como inicio, salvo para el personal de oficina.
const computeTaskStart = (jobsData: { id: string; data: any; isOffice?: boolean }[], wid: string, today: string, officeStaff?: boolean, officeClientIds: string[] = []) => {
  let best: string | null = null;
  for (const j of jobsData) {
    const d = j.data || {};
    if (d.date !== today || d.isCancelled) continue;
    const office = j.isOffice ?? isOfficeJobLocal(d, officeClientIds);
    if (office && !officeStaff) continue;
    const t = jobWorkerStartLocal(d, wid);
    if (t && (!best || t < best)) best = t;
  }
  return best;
};

const sortOverview = (ws: OverviewWorker[]) => [...ws].sort((a, b) => {
  const hasTask = (w: OverviewWorker) => (w.taskStart ? 0 : 1);
  const order: Record<string, number> = { in: 0, paused: 1, out: 2, none: 3 };
  return (hasTask(a) - hasTask(b))
    || (order[a.state] - order[b.state])
    || String(a.taskStart || '99:99').localeCompare(String(b.taskStart || '99:99'))
    || String(a.name).localeCompare(String(b.name));
});

interface AdminLog {
  id: string;
  workerId: string;
  type: string;
  label: string;
  ts: string;
  time: string;
  date: string;
  source: string;
  correctsId: string | null;
  correctionReason: string | null;
  createdBy: string | null;
  superseded?: boolean;
  voided?: boolean;
  createdAt?: string;
  workerName?: string;
  workerDni?: string;
}

interface OverviewWorker {
  id: string;
  name: string;
  dni: string;
  code?: string;
  contractType?: string | null;
  officeStaff?: boolean;
  hasPush?: boolean;
  state: 'none' | 'in' | 'paused' | 'out';
  count: number;
  taskStart?: string | null;
  taskDue?: boolean;
  late?: boolean;
  lateMin?: number | null;
  sinceStartMin?: number | null;
  logs: AdminLog[];
}

type AdminView = 'overview' | 'history' | 'export' | 'settings';

type GpsMode = 'off' | 'optional' | 'required';

const STATE_BADGE: Record<OverviewWorker['state'], { label: string; classes: string }> = {
  in: { label: 'Trabajando', classes: 'bg-green-100 text-green-700' },
  paused: { label: 'En pausa', classes: 'bg-amber-100 text-amber-700' },
  out: { label: 'Cerrado', classes: 'bg-blue-100 text-blue-700' },
  none: { label: 'Sin fichar', classes: 'bg-slate-100 text-slate-500' }
};

function workedMinutesToday(logs: AdminLog[]) {
  const eff = logs.filter(l => !l.superseded && !l.voided && l.type !== 'void');
  let minutes = 0;
  let open: number | null = null;
  for (const l of eff) {
    const t = new Date(l.ts).getTime();
    if (l.type === 'in' || l.type === 'pause_end') open = t;
    else if ((l.type === 'out' || l.type === 'pause_start') && open !== null) {
      minutes += Math.max(0, (t - open) / 60000);
      open = null;
    }
  }
  if (open !== null) minutes += Math.max(0, (Date.now() - open) / 60000);
  return minutes;
}

function formatMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

// ---------- Login ----------

function AdminLogin({ onLogin }: { onLogin: (token: string, email: string, refreshToken?: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(AUTH_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Error de acceso');
      localStorage.setItem(TOKEN_KEY, data.token);
      if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken);
      onLogin(data.token, data.email, data.refreshToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white w-full max-w-md p-10 rounded-[40px] shadow-2xl border border-slate-100">
        <div className="text-center mb-10">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-lg">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-[900] text-slate-900 italic uppercase tracking-tighter mb-2">
            Registro de Jornada
          </h1>
          <p className="text-[10px] font-black text-blue-600 uppercase tracking-[0.2em]">
            Panel de Administración · Descargas Josan
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">
              Correo Electrónico
            </label>
            <div className="relative group">
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-blue-500 transition-colors">
                <Mail className="w-5 h-5" />
              </div>
              <input
                type="email"
                required
                placeholder="usuario@ejemplo.com"
                className="w-full bg-slate-50 text-slate-900 text-sm font-bold pl-12 pr-4 py-4 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all placeholder:text-slate-300"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">
              Contraseña
            </label>
            <div className="relative group">
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-blue-500 transition-colors">
                <Lock className="w-5 h-5" />
              </div>
              <input
                type="password"
                required
                placeholder="••••••••"
                className="w-full bg-slate-50 text-slate-900 text-sm font-bold pl-12 pr-4 py-4 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all placeholder:text-slate-300"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-2xl text-xs font-bold flex items-center gap-3 bg-red-50 text-red-600 border border-red-100">
              <AlertCircle className="w-5 h-5 shrink-0" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-5 rounded-[28px] font-black text-xs uppercase tracking-[0.15em] bg-slate-900 hover:bg-slate-800 text-white hover:scale-[1.02] active:scale-95 transition-all shadow-xl shadow-slate-200 flex items-center justify-center gap-3 mt-4"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <>Acceder <ArrowRight className="w-4 h-4" /></>}
          </button>
        </form>

        <p className="mt-8 text-center text-[10px] font-bold text-slate-300 uppercase tracking-widest">
          Mismas credenciales que la app principal
        </p>
      </div>
    </div>
  );
}

// ---------- Modal de corrección ----------

interface ModalState {
  kind: 'add' | 'correct' | 'void';
  workerId: string;
  date: string;
  log?: AdminLog;
  defaultType?: string;
}

function ActionModal({
  modal,
  onClose,
  onSubmit,
  saving
}: {
  modal: ModalState;
  onClose: () => void;
  onSubmit: (payload: { type?: string; ts?: string; reason: string }) => void;
  saving: boolean;
}) {
  const [type, setType] = useState(modal.defaultType || 'in');
  const [dateTime, setDateTime] = useState(() => {
    const base = modal.log ? new Date(modal.log.ts) : new Date(`${modal.date}T08:00`);
    const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  });
  const [reasonChoice, setReasonChoice] = useState('');
  const [reasonText, setReasonText] = useState('');

  const titles = { add: 'Añadir Fichaje', correct: 'Corregir Hora', void: 'Anular Fichaje' };

  const REASON_OPTIONS = [
    'Olvido de fichaje del operario',
    'Error al fichar (hora o tipo incorrecto)',
    'Problema técnico (app, GPS o cobertura)',
    'Comunicado a la oficina'
  ];
  const OTHER = '__otros';
  const finalReason = reasonChoice === OTHER ? reasonText.trim() : reasonChoice;
  const reasonValid = reasonChoice === OTHER ? Boolean(reasonText.trim()) : Boolean(reasonChoice);

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-md rounded-[32px] p-8 shadow-2xl animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
        <h3 className="text-lg font-black text-slate-900 italic uppercase tracking-tighter mb-6">
          {titles[modal.kind]}
        </h3>

        <div className="space-y-4">
          {modal.kind === 'add' && (
            <div>
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 block mb-1.5">Tipo</label>
              <select
                value={type}
                onChange={e => setType(e.target.value)}
                className="w-full bg-slate-50 text-sm font-bold px-4 py-3.5 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
              >
                <option value="in">Entrada</option>
                <option value="pause_start">Inicio pausa</option>
                <option value="pause_end">Fin pausa</option>
                <option value="out">Salida</option>
              </select>
            </div>
          )}

          {modal.kind !== 'void' && (
            <div>
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 block mb-1.5">Fecha y hora</label>
              <input
                type="datetime-local"
                value={dateTime}
                onChange={e => setDateTime(e.target.value)}
                className="w-full bg-slate-50 text-sm font-bold px-4 py-3.5 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
              />
            </div>
          )}

          {modal.kind === 'void' && modal.log && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-100 text-xs font-bold text-rose-700">
              Se anulará el fichaje "{modal.log.label}" de las {modal.log.time}. El registro original queda guardado como anulado.
            </div>
          )}

          <div>
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 block mb-1.5">Motivo *</label>
            <select
              value={reasonChoice}
              onChange={e => setReasonChoice(e.target.value)}
              className="w-full bg-slate-50 text-sm font-bold px-4 py-3.5 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50"
            >
              <option value="">— Selecciona un motivo —</option>
              {REASON_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
              <option value={OTHER}>Otros…</option>
            </select>
            {reasonChoice === OTHER && (
              <input
                type="text"
                value={reasonText}
                onChange={e => setReasonText(e.target.value)}
                placeholder="Escribe el motivo"
                autoFocus
                className="mt-2 w-full bg-slate-50 text-sm font-bold px-4 py-3.5 rounded-2xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50 placeholder:text-slate-300"
              />
            )}
          </div>
        </div>

        <div className="mt-8 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-4 rounded-2xl bg-slate-100 text-slate-600 font-black text-[11px] uppercase tracking-widest hover:bg-slate-200 transition-all"
          >
            Cancelar
          </button>
          <button
            onClick={() => onSubmit({ type, ts: dateTime, reason: finalReason })}
            disabled={saving || !reasonValid}
            className="flex-1 py-4 rounded-2xl bg-slate-900 text-white font-black text-[11px] uppercase tracking-widest hover:bg-slate-800 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Vistas ----------

type OverviewFilter = 'all' | OverviewWorker['state'] | 'notask' | 'nopush';

const STATE_DOT: Record<OverviewWorker['state'], string> = {
  in: 'bg-green-500',
  paused: 'bg-amber-500',
  out: 'bg-blue-400',
  none: 'bg-slate-300'
};

function OverviewPanel({ workers, loading, onRefresh, onOpenHistory, graceMin, nowMin, date, onDateChange, onRemind, onAction }: {
  workers: OverviewWorker[];
  loading: boolean;
  onRefresh: () => void;
  onOpenHistory: (workerId: string) => void;
  graceMin: number;
  nowMin: number;
  date: string;
  onDateChange: (date: string) => void;
  onRemind: (workerId: string) => Promise<{ sent: number; message?: string }>;
  onAction: (m: ModalState) => void;
}) {
  const [filter, setFilter] = useState('');
  const [stateFilter, setStateFilter] = useState<OverviewFilter>('all');
  const [idleOpen, setIdleOpen] = useState(false);
  const [remindState, setRemindState] = useState<Record<string, 'sending' | 'sent' | 'nosub' | 'error'>>({});
  const isToday = date === madridDateStrLocal();

  const counts = {
    in: workers.filter(w => w.state === 'in').length,
    paused: workers.filter(w => w.state === 'paused').length,
    out: workers.filter(w => w.state === 'out').length,
    none: workers.filter(w => w.state === 'none' && w.taskStart).length,
    notask: workers.filter(w => w.state === 'none' && !w.taskStart).length,
    nopush: workers.filter(w => !w.hasPush).length
  };

  const filtered = workers.filter(w => {
    if (stateFilter === 'none' && !(w.state === 'none' && w.taskStart)) return false;
    else if (stateFilter === 'notask' && !(w.state === 'none' && !w.taskStart)) return false;
    else if (stateFilter === 'nopush' && w.hasPush) return false;
    else if (stateFilter !== 'all' && stateFilter !== 'none' && stateFilter !== 'notask' && stateFilter !== 'nopush' && w.state !== stateFilter) return false;
    if (!filter) return true;
    const q = filter.toLowerCase();
    return (
      w.name?.toLowerCase().includes(q) ||
      w.dni?.toLowerCase().includes(q) ||
      String(w.code || '').toLowerCase().includes(q)
    );
  });

  const stateButtons: { id: OverviewFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Todos', count: workers.length },
    { id: 'in', label: 'Trabajando', count: counts.in },
    { id: 'paused', label: 'En pausa', count: counts.paused },
    { id: 'out', label: 'Cerrados', count: counts.out },
    { id: 'none', label: 'Sin fichar', count: counts.none },
    { id: 'notask', label: 'No trabaja', count: counts.notask },
    { id: 'nopush', label: 'Sin push', count: counts.nopush }
  ];

  // Los que no trabajan van colapsados en un grupo al final (salvo al filtrar por ellos)
  const idleRows = filtered.filter(w => w.state === 'none' && !w.taskStart);
  const activeRows = filtered.filter(w => !(w.state === 'none' && !w.taskStart));
  const display: (OverviewWorker | 'idle-header')[] = stateFilter === 'notask'
    ? idleRows
    : stateFilter === 'nopush'
      ? filtered
      : [...activeRows, ...(idleRows.length ? (['idle-header'] as const) : []), ...(idleOpen ? idleRows : [])];

  return (
    <div className="p-6">
      {/* Filtros (anclados arriba al hacer scroll) */}
      <div className="sticky top-0 z-30 -mx-6 -mt-6 px-6 h-16 mb-4 bg-slate-50 flex items-center gap-4 overflow-x-auto">
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-slate-200 rounded-xl bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-500">
            <button
              onClick={() => { const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() - 1); onDateChange(madridDateStrLocal(d)); }}
              title="Día anterior"
              className="shrink-0 w-8 self-stretch flex items-center justify-center text-slate-400 hover:text-blue-600 hover:bg-slate-50 transition-colors border-r border-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              value={date}
              onChange={e => e.target.value && onDateChange(e.target.value)}
              className="p-2.5 text-xs font-bold focus:outline-none bg-white"
            />
            <button
              onClick={() => { const d = new Date(`${date}T00:00:00`); d.setDate(d.getDate() + 1); onDateChange(madridDateStrLocal(d)); }}
              title="Día siguiente"
              className="shrink-0 w-8 self-stretch flex items-center justify-center text-slate-400 hover:text-blue-600 hover:bg-slate-50 transition-colors border-l border-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {!isToday && (
            <button
              onClick={() => onDateChange(madridDateStrLocal())}
              className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors"
            >
              Hoy
            </button>
          )}
        </div>
        <input
          type="text"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="🔍 Código, nombre o DNI..."
          className="w-64 p-2.5 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
        />
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Estado</span>
          {stateButtons.map(b => (
            <button
              key={b.id}
              onClick={() => setStateFilter(b.id)}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors border ${
                stateFilter === b.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'
              }`}
            >
              {b.label} <span className="opacity-60">{b.count}</span>
            </button>
          ))}
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="ml-auto flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest text-slate-600 hover:bg-slate-50 transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Tabla */}
      <div className="bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm overflow-clip">
        {loading && workers.length === 0 ? (
          <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
        ) : (
          <div>
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-100 border-b border-slate-200 sticky top-16 z-20">
                <tr>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest w-16">Cód.</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Operario</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Inicio</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Entrada</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Pausa</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Salida</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest text-right">Tiempo hoy</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Estado</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Incidencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {display.map(item => {
                  if (item === 'idle-header') {
                    return (
                      <tr
                        key="idle-header"
                        onClick={(e) => { e.stopPropagation(); setIdleOpen(o => !o); }}
                        className="bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors"
                      >
                        <td colSpan={9} className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400">
                            <ChevronRight className={`w-3.5 h-3.5 transition-transform ${idleOpen ? 'rotate-90' : ''}`} />
                            No trabaja · {idleRows.length}
                          </span>
                        </td>
                      </tr>
                    );
                  }
                  const w = item;
                  const eff = w.logs.filter(l => !l.superseded && !l.voided && l.type !== 'void');
                  const entries = eff.filter(l => l.type === 'in');
                  const exits = eff.filter(l => l.type === 'out');

                  const pauses: { start: AdminLog; end?: AdminLog }[] = [];
                  let openPause: AdminLog | null = null;
                  for (const l of eff) {
                    if (l.type === 'pause_start') openPause = l;
                    else if (l.type === 'pause_end' && openPause) {
                      pauses.push({ start: openPause, end: l });
                      openPause = null;
                    }
                  }
                  if (openPause) pauses.push({ start: openPause });

                  const mins = workedMinutesToday(w.logs);
                  const lastWithGps = [...eff].reverse().find(l => l.lat != null && l.lng != null);

                  const Time = ({ t, log }: { t: string; log?: AdminLog }) => (
                    <span className={`inline-flex items-center gap-1 font-medium tabular-nums ${log && (log.source === 'admin' || log.correctsId) ? 'text-blue-600' : 'text-slate-800'}`}>
                      {log ? (
                        <button
                          onClick={e => { e.stopPropagation(); onAction({ kind: 'correct', workerId: w.id, date, log }); }}
                          title="Corregir esta hora"
                          className="hover:underline decoration-dotted underline-offset-2 rounded px-0.5 -mx-0.5 hover:bg-blue-50 transition-colors cursor-pointer"
                        >
                          {t}
                        </button>
                      ) : t}
                      {log && log.lat != null && log.lng != null && (
                        <a
                          href={`https://www.google.com/maps?q=${log.lat},${log.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Ver ubicación"
                          onClick={e => e.stopPropagation()}
                          className="text-emerald-500 hover:text-emerald-700"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </span>
                  );

                  const AddCell = ({ defaultType }: { defaultType: string }) => (
                    <button
                      onClick={e => { e.stopPropagation(); onAction({ kind: 'add', workerId: w.id, date, defaultType }); }}
                      title="Añadir fichaje"
                      className="text-slate-300 font-bold hover:text-blue-500 hover:bg-blue-50 rounded px-1 transition-colors"
                    >
                      —
                    </button>
                  );

                  return (
                    <tr
                      key={w.id}
                      onClick={() => onOpenHistory(w.id)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <div
                          title={
                            !w.taskStart
                              ? 'Sin tarea asignada hoy'
                              : w.taskDue
                                ? `Tarea desde las ${w.taskStart} — jornada iniciada`
                                : `Tarea asignada — empieza a las ${w.taskStart}`
                          }
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-[10px] border ${
                            !w.taskStart
                              ? 'bg-slate-100 text-slate-500 border-slate-200'
                              : w.taskDue
                                ? 'bg-green-100 text-green-700 border-green-300'
                                : 'bg-amber-100 text-amber-700 border-amber-300'
                          }`}
                        >
                          {w.code || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <p className={`font-semibold text-sm ${w.contractType === 'Fijo Discontinuo' ? 'text-rose-600' : 'text-slate-800'}`}>{w.name}</p>
                          {w.hasPush
                            ? <span title="Notificaciones push activadas"><Bell className="w-3 h-3 text-emerald-500" /></span>
                            : <span title="Sin notificaciones push — no recibirá avisos"><BellOff className="w-3 h-3 text-slate-300" /></span>}
                        </div>
                        <p className="text-[10px] text-slate-400 uppercase tracking-tight">{w.dni}</p>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {w.taskStart ? (
                          <span className="font-black tabular-nums text-slate-800">{w.taskStart}</span>
                        ) : (
                          <span className="text-slate-300 font-bold">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {entries.length === 0 ? (
                          <AddCell defaultType="in" />
                        ) : (
                          <div className="space-y-0.5">
                            {entries.map(l => <div key={l.id}><Time t={l.time} log={l} /></div>)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {pauses.length === 0 ? (
                          <AddCell defaultType="pause_start" />
                        ) : (
                          <div className="space-y-0.5">
                            {pauses.map((p, i) => (
                              <div key={i} className="flex items-center gap-1">
                                <Time t={p.start.time} log={p.start} />
                                <span className="text-slate-300 font-bold">→</span>
                                {p.end ? <Time t={p.end.time} log={p.end} /> : <span className="text-amber-600 font-black">…</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {exits.length === 0 ? (
                          <AddCell defaultType="out" />
                        ) : (
                          <div className="space-y-0.5">
                            {exits.map(l => <div key={l.id}><Time t={l.time} log={l} /></div>)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-right">
                        {mins > 0 ? (
                          <span className="font-medium tabular-nums text-slate-800">{formatMinutes(mins)}</span>
                        ) : (
                          <span className="text-slate-300 font-bold">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span className={`h-2 w-2 rounded-full ${STATE_DOT[w.state]}`} />
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-600">
                            {w.state === 'none' && !w.taskStart ? 'No trabaja' : STATE_BADGE[w.state].label}
                          </span>
                          {lastWithGps && (
                            <span title="Último fichaje con GPS">
                              <MapPin className="w-3 h-3 text-emerald-500" />
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                        {(() => {
                          const sinceMin = w.state === 'none' && w.taskStart
                            ? nowMin - minutesOf(w.taskStart) : null;
                          if (sinceMin === null || sinceMin <= 0) {
                            return <span className="text-slate-300 font-bold">—</span>;
                          }
                          const isLate = sinceMin > graceMin;
                          return (
                            <span
                              title={`Tarea desde las ${w.taskStart} — debería haber fichado hace ${formatMinutes(sinceMin)}`}
                              className={`inline-flex items-center gap-1.5 ${isLate ? 'text-rose-600' : 'text-amber-600'}`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-black uppercase tracking-widest">
                                Sin fichar · hace {formatMinutes(sinceMin)}
                              </span>
                            </span>
                          );
                        })()}
                        {w.state === 'none' && (
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (remindState[w.id] === 'sending') return;
                              setRemindState(s => ({ ...s, [w.id]: 'sending' }));
                              try {
                                const r = await onRemind(w.id);
                                setRemindState(s => ({ ...s, [w.id]: r.sent > 0 ? 'sent' : 'nosub' }));
                              } catch {
                                setRemindState(s => ({ ...s, [w.id]: 'error' }));
                              }
                            }}
                            disabled={remindState[w.id] === 'sending'}
                            title={
                              remindState[w.id] === 'sent' ? 'Recordatorio enviado' :
                              remindState[w.id] === 'nosub' ? 'Sin notificaciones activadas en su móvil' :
                              remindState[w.id] === 'error' ? 'Error al enviar — pulsa para reintentar' :
                              'Enviar recordatorio de fichaje'
                            }
                            className={`shrink-0 flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                              remindState[w.id] === 'sent'
                                ? 'bg-green-100 text-green-600'
                                : remindState[w.id] === 'nosub'
                                  ? 'bg-amber-100 text-amber-600'
                                  : remindState[w.id] === 'error'
                                    ? 'bg-rose-100 text-rose-600'
                                    : 'bg-slate-100 text-slate-500 hover:bg-blue-100 hover:text-blue-600'
                            }`}
                          >
                            {remindState[w.id] === 'sending'
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              : remindState[w.id] === 'sent'
                                ? <CheckCircle2 className="w-3.5 h-3.5" />
                                : <Bell className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {display.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-16 text-center text-xs font-black uppercase tracking-widest text-slate-400">
                      Sin operarios con ese filtro
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function HistoryPanel({
  workers, workerId, onWorkerChange, month, onMonthChange, logs, loading, onRefresh, onAction
}: {
  workers: OverviewWorker[];
  workerId: string;
  onWorkerChange: (id: string) => void;
  month: string;
  onMonthChange: (m: string) => void;
  logs: AdminLog[];
  loading: boolean;
  onRefresh: () => void;
  onAction: (m: ModalState) => void;
}) {
  const byDate: Record<string, AdminLog[]> = {};
  for (const l of logs) {
    (byDate[l.date] = byDate[l.date] || []).push(l);
  }
  const dates = Object.keys(byDate).sort().reverse();

  const logById: Record<string, AdminLog> = {};
  for (const l of logs) logById[l.id] = l;

  return (
    <div className="p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          value={workerId}
          onChange={e => onWorkerChange(e.target.value)}
          className="bg-white text-sm font-medium px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 min-w-[240px]"
        >
          <option value="">Selecciona operario…</option>
          {[...workers].sort((a, b) => String(a.name).localeCompare(String(b.name))).map(w => (
            <option key={w.id} value={w.id}>{w.name} · {w.dni}{w.code ? ` (${w.code})` : ''}</option>
          ))}
        </select>
        <input
          type="month"
          value={month}
          onChange={e => onMonthChange(e.target.value)}
          className="bg-white text-sm font-medium px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {workerId && (
          <button
            onClick={onRefresh}
            disabled={loading}
            className="ml-auto flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-widest text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        )}
      </div>

      {!workerId ? (
        <div className="rounded-2xl bg-white ring-1 ring-slate-200 p-16 text-center">
          <CalendarDays className="w-10 h-10 mx-auto text-slate-200 mb-3" />
          <p className="text-xs font-black uppercase tracking-widest text-slate-400">Elige un operario para ver su registro</p>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-blue-600" /></div>
      ) : (
        <div className="bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-100 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-4 w-[1%] whitespace-nowrap text-[10px] font-black uppercase text-slate-500 tracking-widest">Fecha</th>
                  <th className="px-4 py-4 w-[1%] whitespace-nowrap text-[10px] font-black uppercase text-slate-500 tracking-widest">Entrada</th>
                  <th className="px-4 py-4 w-[1%] whitespace-nowrap text-[10px] font-black uppercase text-slate-500 tracking-widest">Pausa</th>
                  <th className="px-4 py-4 w-[1%] whitespace-nowrap text-[10px] font-black uppercase text-slate-500 tracking-widest">Salida</th>
                  <th className="px-4 py-4 w-[1%] whitespace-nowrap text-[10px] font-black uppercase text-slate-500 tracking-widest text-right">Total</th>
                  <th className="px-4 py-4 text-[10px] font-black uppercase text-slate-500 tracking-widest">Observaciones</th>
                  <th className="px-4 py-4 w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dates.map(date => {
                  const dayLogs = byDate[date];
                  const d = new Date(`${date}T00:00:00`);
                  const eff = dayLogs.filter(l => !l.superseded && !l.voided && l.type !== 'void');
                  const entries = eff.filter(l => l.type === 'in');
                  const exits = eff.filter(l => l.type === 'out');
                  const supersededLogs = dayLogs.filter(l => (l.superseded || l.voided) && l.type !== 'void');
                  const corrections = dayLogs.filter(l => l.correctionReason);

                  const pauses: { start: AdminLog; end?: AdminLog }[] = [];
                  let openPause: AdminLog | null = null;
                  for (const l of eff) {
                    if (l.type === 'pause_start') openPause = l;
                    else if (l.type === 'pause_end' && openPause) {
                      pauses.push({ start: openPause, end: l });
                      openPause = null;
                    }
                  }
                  if (openPause) pauses.push({ start: openPause });

                  const mins = workedMinutesToday(dayLogs);

                  const Punch = ({ l }: { l: AdminLog }) => (
                    <div className="flex items-center gap-1 group">
                      <span className="font-medium tabular-nums text-slate-800">{l.time}</span>
                      {l.lat != null && l.lng != null && (
                        <a
                          href={`https://www.google.com/maps?q=${l.lat},${l.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Ver ubicación"
                          onClick={e => e.stopPropagation()}
                          className="text-emerald-500 hover:text-emerald-700"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {l.source === 'admin' && (
                        <span className="text-[9px] font-semibold uppercase tracking-wider text-indigo-400">admin</span>
                      )}
                      {l.correctsId && (
                        <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-400">corr.</span>
                      )}
                      <button
                        onClick={() => onAction({ kind: 'correct', workerId, date, log: l })}
                        title="Corregir hora"
                        className="p-1 rounded text-slate-300 hover:bg-blue-50 hover:text-blue-600 transition-all"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onAction({ kind: 'void', workerId, date, log: l })}
                        title="Anular fichaje"
                        className="p-1 rounded text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition-all"
                      >
                        <Ban className="w-3 h-3" />
                      </button>
                    </div>
                  );

                  return (
                    <tr key={date} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-800 text-[17px] capitalize">
                          {d.toLocaleDateString('es-ES', { weekday: 'short' })}
                          <span className="text-slate-400"> · </span>
                          {d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-sm align-top whitespace-nowrap">
                        {entries.length === 0 ? <span className="text-slate-300">—</span> : (
                          <div className="space-y-1">{entries.map(l => <Punch key={l.id} l={l} />)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm align-top whitespace-nowrap">
                        {pauses.length === 0 ? <span className="text-slate-300">—</span> : (
                          <div className="space-y-1">
                            {pauses.map((p, i) => (
                              <div key={i} className="flex items-center gap-1">
                                <Punch l={p.start} />
                                <span className="text-slate-300">→</span>
                                {p.end ? <Punch l={p.end} /> : <span className="text-amber-600 font-medium">…</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm align-top whitespace-nowrap">
                        {exits.length === 0 ? <span className="text-slate-300">—</span> : (
                          <div className="space-y-1">{exits.map(l => <Punch key={l.id} l={l} />)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-right align-top whitespace-nowrap">
                        {mins > 0 ? (
                          <span className="font-medium tabular-nums text-slate-800">{formatMinutes(mins)}</span>
                        ) : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {(() => {
                          const byTarget: Record<string, AdminLog> = {};
                          for (const l of dayLogs) if (l.correctsId) byTarget[l.correctsId] = l;
                          const chains: AdminLog[][] = dayLogs
                            .filter(l => !l.correctsId)
                            .map(root => {
                              const chain = [root];
                              let cur = root;
                              while (byTarget[cur.id]) { cur = byTarget[cur.id]; chain.push(cur); }
                              return chain;
                            })
                            .filter(ch => ch.length > 1);
                          const orphans = corrections.filter(c => !c.correctsId);
                          // Tooltip con la cadena completa: cada paso con motivo, autor y cuándo
                          const chainTitle = (chain: AdminLog[]) =>
                            chain.slice(1).map(m =>
                              m.type === 'void'
                                ? `Anulación — "${m.correctionReason}" · ${m.createdBy || '?'} · ${fmtWhen(m.createdAt)}`
                                : `${m.label} ${m.time} — "${m.correctionReason}" · ${m.createdBy || '?'} · ${fmtWhen(m.createdAt)}`
                            ).join('\n');
                          return (
                            <div className="space-y-1">
                              {chains.map(chain => {
                                const head = chain[chain.length - 1];
                                if (head.type === 'void') {
                                  // La anulación invalida al penúltimo; el anterior vuelve a valer
                                  const effIdx = chain.length - 3;
                                  return (
                                    <p key={chain[0].id} className="text-[10px] text-slate-400" title={chainTitle(chain)}>
                                      {chain.slice(0, -1).map((m, i) => (
                                        <span key={m.id}>
                                          {i > 0 && ' → '}
                                          <span className={i === effIdx ? 'text-slate-600' : 'line-through'}>
                                            {i === 0 ? `${m.label} ` : ''}{m.time}
                                          </span>
                                        </span>
                                      ))}
                                      <span className="ml-1 text-slate-500">— Anulación: {head.correctionReason}</span>
                                    </p>
                                  );
                                }
                                return (
                                  <p key={chain[0].id} className="text-[10px] text-slate-400" title={chainTitle(chain)}>
                                    {chain.map((m, i) => (
                                      <span key={m.id}>
                                        {i > 0 && ' → '}
                                        <span className={i === chain.length - 1 ? 'text-slate-600 font-semibold' : 'line-through'}>
                                          {i === 0 ? `${m.label} ` : ''}{m.time}
                                        </span>
                                      </span>
                                    ))}
                                    <span className="ml-1 text-slate-500">· Corrección: {head.correctionReason}</span>
                                  </p>
                                );
                              })}
                              {orphans.map(l => (
                                <p key={`r-${l.id}`} className="text-[10px] text-slate-400" title={`${l.createdBy || '?'} · ${fmtWhen(l.createdAt)}`}>
                                  {l.type === 'void' ? 'Anulación' : 'Corrección'}: {l.correctionReason}
                                </p>
                              ))}
                              {chains.length === 0 && orphans.length === 0 && (
                                <span className="text-slate-200">—</span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <button
                          onClick={() => onAction({ kind: 'add', workerId, date })}
                          title="Añadir fichaje este día"
                          className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-100 hover:text-slate-600 transition-all"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {dates.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center">
                      <p className="text-xs font-black uppercase tracking-widest text-slate-400">Sin fichajes en este mes</p>
                      <button
                        onClick={() => onAction({ kind: 'add', workerId, date: `${month}-01` })}
                        className="mt-4 px-6 py-3 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-slate-800"
                      >
                        + Añadir fichaje
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

type EmailConds = { noEntry: boolean; noExit: boolean; openPause: boolean; late: boolean };

function SettingsPanel({ apiCall, token }: { apiCall: (payload: Record<string, unknown>) => Promise<any>; token: string | null }) {
  const [gpsMode, setGpsMode] = useState<GpsMode>('optional');
  const [requireTask, setRequireTask] = useState(true);
  const [notifyDelayMin, setNotifyDelayMin] = useState(15);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailHour, setEmailHour] = useState(21);
  const [emailLateMin, setEmailLateMin] = useState(10);
  const [emailDigest, setEmailDigest] = useState('david.solano@descargasjosan.com');
  const [emailConds, setEmailConds] = useState<EmailConds>({ noEntry: true, noExit: true, openPause: true, late: true });
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDate, setPreviewDate] = useState(madridDateStrLocal());
  const [preview, setPreview] = useState<{ date: string; resendConfigured: boolean; alerts: { name: string; email: string | null; violations: string[]; adminFixes: string[] }[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'clock' | 'push' | 'email'>('clock');

  useEffect(() => {
    apiCall({ action: 'settings' })
      .then(d => {
        if (d.settings?.gpsMode) setGpsMode(d.settings.gpsMode);
        if (typeof d.settings?.requireTask === 'boolean') setRequireTask(d.settings.requireTask);
        if (Number.isFinite(d.settings?.notifyDelayMin)) setNotifyDelayMin(d.settings.notifyDelayMin);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    apiCall({ action: 'email-settings' })
      .then(d => {
        const s = d.settings;
        if (!s) return;
        if (typeof s.enabled === 'boolean') setEmailEnabled(s.enabled);
        if (Number.isFinite(s.sendHour)) setEmailHour(s.sendHour);
        if (Number.isFinite(s.lateMin)) setEmailLateMin(s.lateMin);
        if (s.officeDigestEmail) setEmailDigest(s.officeDigestEmail);
        if (s.conditions) setEmailConds({ noEntry: !!s.conditions.noEntry, noExit: !!s.conditions.noExit, openPause: !!s.conditions.openPause, late: !!s.conditions.late });
      })
      .catch(() => {});
  }, [apiCall]);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    try {
      await apiCall({ action: 'save-settings', settings: { gpsMode, requireTask, notifyDelayMin } });
      await apiCall({
        action: 'save-email-settings',
        settings: { enabled: emailEnabled, sendHour: emailHour, lateMin: emailLateMin, officeDigestEmail: emailDigest, conditions: emailConds }
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const runPreview = async () => {
    setPreviewLoading(true);
    setPreview(null);
    try {
      const res = await fetch(EMAIL_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'preview', date: previewDate })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Error');
      setPreview(data);
    } catch (e: any) {
      setError(e.message || 'Error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const options: { id: GpsMode; title: string; desc: string }[] = [
    { id: 'off', title: 'Desactivada', desc: 'El fichaje no pide ni guarda ubicación.' },
    { id: 'optional', title: 'Opcional', desc: 'Se pide permiso al fichar y se guarda si el operario acepta. Si lo deniega, el fichaje se registra igualmente sin coordenadas.' },
    { id: 'required', title: 'Obligatoria', desc: 'Sin ubicación no se registra el fichaje — el operario debe aceptar el permiso GPS.' }
  ];

  return (
    <div className="p-6">
      {/* Pestañas de secciones */}
      <div className="max-w-xl flex gap-2 mb-6">
        {([
          ['clock', 'Fichaje'],
          ['push', 'Aviso push'],
          ['email', 'Avisos por email']
        ] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all ${
              tab === id
                ? 'bg-slate-900 text-white shadow-lg shadow-slate-200'
                : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:text-slate-700 hover:ring-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-start gap-5">
      <div className="min-w-0 shrink-0">
      {tab === 'clock' && (<>
      <div className="max-w-xl bg-white rounded-3xl ring-1 ring-slate-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <MapPin className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Geolocalización al fichar</h3>
        </div>
        <p className="text-xs font-bold text-slate-400 mb-6">
          La ubicación solo se captura en el instante de fichar; nunca se rastrea en segundo plano.
        </p>

        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>
        ) : (
          <>
            <div className="space-y-3">
              {options.map(o => (
                <button
                  key={o.id}
                  onClick={() => setGpsMode(o.id)}
                  className={`w-full text-left rounded-2xl border-2 p-4 transition-all ${
                    gpsMode === o.id
                      ? 'border-blue-500 bg-blue-50/50 ring-4 ring-blue-50'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                      gpsMode === o.id ? 'border-blue-600' : 'border-slate-300'
                    }`}>
                      {gpsMode === o.id && <div className="h-2 w-2 rounded-full bg-blue-600" />}
                    </div>
                    <div>
                      <p className="text-sm font-black text-slate-900 uppercase tracking-wide">{o.title}</p>
                      <p className="text-xs font-bold text-slate-400 mt-0.5">{o.desc}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>

          </>
        )}
      </div>

      {/* Fichar solo con tarea asignada */}
      <div className="max-w-xl bg-white rounded-3xl ring-1 ring-slate-200 p-8 shadow-sm mt-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <CalendarDays className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Tarea asignada</h3>
        </div>
        <p className="text-xs font-bold text-slate-400 mb-6">
          Si está activo, el operario solo puede fichar los días en que tiene algún trabajo asignado en la planificación.
        </p>

        {loading ? null : (
          <button
            onClick={() => setRequireTask(!requireTask)}
            className="flex w-full items-center justify-between rounded-2xl border-2 border-slate-200 bg-white p-4 transition-all hover:border-slate-300"
          >
            <div className="text-left">
              <p className="text-sm font-black text-slate-900 uppercase tracking-wide">Fichar solo con tarea</p>
              <p className="text-xs font-bold text-slate-400 mt-0.5">
                {requireTask ? 'Sin tarea asignada, el botón de fichar aparece desactivado.' : 'El operario puede fichar aunque no tenga tarea.'}
              </p>
            </div>
            <div className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${requireTask ? 'bg-blue-600' : 'bg-slate-200'}`}>
              <div className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${requireTask ? 'left-[22px]' : 'left-0.5'}`} />
            </div>
          </button>
        )}
      </div>
      </>)}

      {tab === 'push' && (
      <div className="max-w-xl bg-white rounded-3xl ring-1 ring-slate-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Bell className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Aviso de fichaje</h3>
        </div>
        <p className="text-xs font-bold text-slate-400 mb-6">
          Si el operario tiene tarea asignada y no ha fichado la entrada pasado este margen desde su hora de inicio, recibe una notificación en su móvil (requiere que active los avisos en el portal).
        </p>

        {loading ? null : (
          <div className="flex items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-4">
            <p className="flex-1 text-sm font-black text-slate-900 uppercase tracking-wide">Avisar tras</p>
            <input
              type="number"
              min={0}
              max={120}
              value={notifyDelayMin}
              onChange={e => setNotifyDelayMin(Math.max(0, Math.min(120, Number(e.target.value) || 0)))}
              className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-blue-500"
            />
            <span className="text-sm font-bold text-slate-400">min</span>
          </div>
        )}
      </div>
      )}

      {tab === 'email' && (
      <div className="max-w-xl bg-white rounded-3xl ring-1 ring-slate-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
            <Mail className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Avisos por email</h3>
        </div>
        <p className="text-xs font-bold text-slate-400 mb-6">
          Cada noche se revisan los fichajes del día y se envía un correo de advertencia a los operarios que hayan incumplido. Las correcciones hechas desde administración se informan en el correo pero no anulan el aviso.
        </p>

        {loading ? null : (
          <div className="space-y-4">
            <button
              onClick={() => setEmailEnabled(!emailEnabled)}
              className="flex w-full items-center justify-between rounded-2xl border-2 border-slate-200 bg-white p-4 transition-all hover:border-slate-300"
            >
              <div className="text-left">
                <p className="text-sm font-black text-slate-900 uppercase tracking-wide">Sistema de avisos</p>
                <p className="text-xs font-bold text-slate-400 mt-0.5">
                  {emailEnabled ? 'Activado: se enviarán correos a la hora programada.' : 'Desactivado: se calcula pero no se envía nada.'}
                </p>
              </div>
              <div className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${emailEnabled ? 'bg-blue-600' : 'bg-slate-200'}`}>
                <div className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${emailEnabled ? 'left-[22px]' : 'left-0.5'}`} />
              </div>
            </button>

            <div className="flex items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-4">
              <p className="flex-1 text-sm font-black text-slate-900 uppercase tracking-wide">Enviar cada día a las</p>
              <input
                type="number"
                min={0}
                max={23}
                value={emailHour}
                onChange={e => setEmailHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-blue-500"
              />
              <span className="text-sm font-bold text-slate-400">h</span>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white p-4">
              <p className="flex-1 text-sm font-black text-slate-900 uppercase tracking-wide">Retraso a partir de</p>
              <input
                type="number"
                min={0}
                max={240}
                value={emailLateMin}
                onChange={e => setEmailLateMin(Math.max(0, Math.min(240, Number(e.target.value) || 0)))}
                className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-blue-500"
              />
              <span className="text-sm font-bold text-slate-400">min</span>
            </div>

            <div className="rounded-2xl border-2 border-slate-200 bg-white p-4 space-y-3">
              <p className="text-sm font-black text-slate-900 uppercase tracking-wide">Motivos de aviso</p>
              {([
                ['noEntry', 'Tenía tarea y no fichó entrada'],
                ['noExit', 'Fichó entrada pero no fichó salida'],
                ['openPause', 'Pausa abierta sin cerrar'],
                ['late', 'Entrada con retraso']
              ] as [keyof EmailConds, string][]).map(([k, label]) => (
                <label key={k} className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailConds[k]}
                    onChange={() => setEmailConds({ ...emailConds, [k]: !emailConds[k] })}
                    className="h-5 w-5 rounded accent-blue-600"
                  />
                  <span className="text-sm font-bold text-slate-700">{label}</span>
                </label>
              ))}
            </div>

            <div className="rounded-2xl border-2 border-slate-200 bg-white p-4">
              <p className="text-sm font-black text-slate-900 uppercase tracking-wide mb-2">Resumen diario a</p>
              <input
                type="text"
                value={emailDigest}
                onChange={e => setEmailDigest(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-blue-500"
              />
              <p className="text-[11px] font-bold text-slate-400 mt-1.5">Recibe un correo con todas las incidencias del día. Puedes poner varios correos separados por comas.</p>
            </div>

            <div className="flex gap-2">
              <input
                type="date"
                value={previewDate}
                onChange={e => e.target.value && setPreviewDate(e.target.value)}
                className="w-40 rounded-2xl border-2 border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none focus:border-blue-500"
              />
              <button
                onClick={runPreview}
                disabled={previewLoading}
                className="flex-1 flex items-center justify-center gap-2 rounded-2xl border-2 border-blue-200 bg-blue-50 p-4 text-sm font-black text-blue-700 uppercase tracking-wide transition-all hover:border-blue-300 disabled:opacity-50"
              >
                {previewLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Vista previa
              </button>
            </div>

          </div>
        )}
      </div>
      )}

      <div className="max-w-xl mt-6">
        <button
          onClick={save}
          disabled={saving || loading}
          className="px-8 py-4 bg-slate-900 text-white rounded-2xl font-black text-[11px] uppercase tracking-widest hover:bg-slate-800 transition-all shadow-lg shadow-slate-200 flex items-center gap-2 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          Guardar ajustes
        </button>
        {saved && (
          <p className="mt-3 text-xs font-black uppercase tracking-widest text-green-600">✓ Guardado</p>
        )}
      </div>
      </div>

      {/* Panel lateral: vista previa de los avisos de hoy */}
      {preview && (
        <div className="sticky top-6 w-full max-w-4xl shrink-0 self-start bg-white rounded-3xl ring-1 ring-slate-200 shadow-sm flex flex-col max-h-[calc(100vh-3rem)]">
          <div className="flex items-center justify-between gap-3 px-6 py-5 border-b border-slate-100">
            <div>
              <p className="text-sm font-black text-slate-900 uppercase tracking-tight">Vista previa · {preview.date}</p>
              <p className="text-xs font-bold text-slate-400 mt-0.5">
                {preview.alerts.length === 0
                  ? 'Sin incidencias: no se enviaría ningún correo'
                  : `${preview.alerts.length} operario(s) recibirían aviso`}
                {!preview.resendConfigured && ' · Resend no configurado'}
              </p>
            </div>
            <button
              onClick={() => setPreview(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {preview.alerts.map(a => (
              <div key={a.name} className="bg-white rounded-2xl p-4 ring-1 ring-slate-200">
                <p className="text-sm font-black text-slate-900">
                  {a.name}
                  {!a.email && <span className="ml-2 text-[11px] font-black text-rose-500">SIN EMAIL</span>}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {a.violations.map((v, i) => (
                    <li key={i} className="text-xs font-bold text-slate-500">• {v}</li>
                  ))}
                </ul>
                {a.adminFixes.length > 0 && (
                  <p className="mt-2 text-[11px] font-bold text-blue-600">Corregido por administración: {a.adminFixes.join(', ')}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function ExportPanel({ apiCall, month, onMonthChange }: {
  apiCall: (payload: Record<string, unknown>) => Promise<any>;
  month: string;
  onMonthChange: (m: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleExport = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const data = await apiCall({ action: 'export', month });
      const logs: AdminLog[] = data.logs || [];

      const [y, m] = month.split('-').map(Number);
      const monthName = new Date(y, m - 1, 1)
        .toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
        .toUpperCase();

      // Agrupar por operario → fecha
      const byWorkerDate = new Map<string, AdminLog[]>();
      for (const l of logs) {
        const key = `${l.workerId}|${l.date}`;
        const arr = byWorkerDate.get(key) || [];
        arr.push(l);
        byWorkerDate.set(key, arr);
      }

      const rows: (string | number)[][] = [];
      const workerIds = [...new Set(logs.map(l => l.workerId))];

      for (const wId of workerIds) {
        const wDates = [...byWorkerDate.keys()]
          .filter(k => k.startsWith(`${wId}|`))
          .map(k => k.split('|')[1])
          .sort();

        for (const date of wDates) {
          const dayLogs = byWorkerDate.get(`${wId}|${date}`)!;
          const eff = dayLogs.filter(l => !l.superseded && l.type !== 'void');
          const first = eff[0];

          const entries = eff.filter(l => l.type === 'in').map(l => l.time);
          const exits = eff.filter(l => l.type === 'out').map(l => l.time);

          const pauses: string[] = [];
          let openPause: AdminLog | null = null;
          for (const l of eff) {
            if (l.type === 'pause_start') openPause = l;
            else if (l.type === 'pause_end' && openPause) {
              pauses.push(`${openPause.time}–${l.time}`);
              openPause = null;
            }
          }
          if (openPause) pauses.push(`${openPause.time}–`);

          const obs: string[] = [];
          for (const x of dayLogs.filter(x => x.superseded && x.type !== 'void')) {
            obs.push(`${x.label} ${x.time} ${x.voided ? 'anulado' : 'sustituido'}`);
          }
          for (const l of dayLogs.filter(x => x.correctionReason)) {
            obs.push(`${l.type === 'void' ? 'Anulación' : 'Corrección'}: ${l.correctionReason}`);
          }

          const mins = workedMinutesToday(dayLogs);
          const [dy, dm, dd] = date.split('-');

          rows.push([
            first?.workerDni || '',
            first?.workerName || wId,
            `${dd}/${dm}/${dy}`,
            entries.join('  '),
            pauses.join('  '),
            exits.join('  '),
            mins > 0 ? formatMinutes(mins) : '',
            obs.join(' | ')
          ]);
        }
      }

      const XLSX = await import('xlsx');
      const sheet = XLSX.utils.aoa_to_sheet([
        [`REGISTRO DE JORNADA — ${monthName}`],
        [`Descargas Josan · Generado el ${new Date().toLocaleDateString('es-ES')}`],
        [],
        ['DNI', 'Operario', 'Fecha', 'Entrada', 'Pausa', 'Salida', 'Total', 'Observaciones'],
        ...rows
      ]);

      sheet['!cols'] = [
        { wch: 12 }, { wch: 26 }, { wch: 11 }, { wch: 14 },
        { wch: 22 }, { wch: 14 }, { wch: 10 }, { wch: 46 }
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, 'Registro');
      XLSX.writeFile(wb, `registro_jornada_${month}.xlsx`);

      setMessage(`Exportados ${rows.length} días de ${monthName.toLowerCase()}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Error al exportar');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6">
      <div className="max-w-lg bg-white rounded-3xl ring-1 ring-slate-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <FileDown className="w-5 h-5" />
          </div>
          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Exportar registro mensual</h3>
        </div>
        <p className="text-xs font-bold text-slate-400 mb-6">
          Genera un Excel con los fichajes del mes: una fila por operario y día, con entradas, pausas, salidas, total y observaciones.
        </p>

        <div className="flex items-center gap-3">
          <input
            type="month"
            value={month}
            onChange={e => onMonthChange(e.target.value)}
            className="bg-slate-50 text-sm font-bold px-4 py-3.5 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleExport}
            disabled={loading}
            className="px-6 py-3.5 bg-slate-900 text-white rounded-2xl font-black text-[11px] uppercase tracking-widest hover:bg-slate-800 transition-all shadow-lg shadow-slate-200 flex items-center gap-2 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
            Exportar Excel
          </button>
        </div>

        {message && (
          <p className="mt-4 text-xs font-bold text-slate-500">{message}</p>
        )}
      </div>
    </div>
  );
}

// ---------- App admin ----------

export default function AdminApp() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [refreshToken, setRefreshToken] = useState<string | null>(() => localStorage.getItem(REFRESH_KEY));
  const [adminEmail, setAdminEmail] = useState('');
  const [view, setView] = useState<AdminView>('overview');
  const [workers, setWorkers] = useState<OverviewWorker[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [historyWorker, setHistoryWorker] = useState('');
  const [historyMonth, setHistoryMonth] = useState(new Date().toISOString().slice(0, 7));
  const [historyLogs, setHistoryLogs] = useState<AdminLog[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [exportMonth, setExportMonth] = useState(new Date().toISOString().slice(0, 7));
  const [modal, setModal] = useState<ModalState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobsData, setJobsData] = useState<{ id: string; data: any; isOffice?: boolean }[]>([]);
  const [officeClientIds, setOfficeClientIds] = useState<string[]>([]);
  const [graceMin, setGraceMin] = useState(15);
  const [todayStr, setTodayStr] = useState(madridDateStrLocal());
  const [overviewDate, setOverviewDate] = useState(madridDateStrLocal());
  const [, setTick] = useState(0);

  const apiCall = useCallback(async (payload: Record<string, unknown>) => {
    const res = await fetch(ADMIN_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      throw new Error('Sesión caducada');
    }
    if (!res.ok) throw new Error(data.message || data.error || 'Error');
    return data;
  }, [token]);

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setOverviewLoading(true);
    setError(null);
    try {
      const data = await apiCall({ action: 'overview', date: overviewDate });
      setWorkers(data.workers || []);
      setJobsData(data.jobs || []);
      setOfficeClientIds(data.officeClientIds || []);
      setGraceMin(Number(data.graceMin ?? 15));
    } catch (err) {
      if (err instanceof Error && err.message !== 'Sesión caducada') setError(err.message);
    } finally {
      setOverviewLoading(false);
    }
  }, [token, apiCall, overviewDate]);

  const handleRemind = useCallback(async (workerId: string): Promise<{ sent: number; message?: string }> => {
    const res = await fetch(PUSH_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'remind', workerId })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error || 'Error');
    return data;
  }, [token]);

  const loadHistory = useCallback(async () => {
    if (!token || !historyWorker) return;
    setHistoryLoading(true);
    try {
      const data = await apiCall({ action: 'history', workerId: historyWorker, month: historyMonth });
      setHistoryLogs(data.logs || []);
    } catch (err) {
      if (err instanceof Error && err.message !== 'Sesión caducada') setError(err.message);
    } finally {
      setHistoryLoading(false);
    }
  }, [token, apiCall, historyWorker, historyMonth]);

  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  // ── Sesion persistente: renovar el access_token con el refresh_token ──
  useEffect(() => {
    if (!token || !refreshToken || !SUPABASE_URL || !SUPABASE_ANON_KEY) return;
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    let dead = false;
    sb.auth.setSession({ access_token: token, refresh_token: refreshToken }).then(({ error }) => {
      if (error && !dead) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(REFRESH_KEY);
        setToken(null);
      }
    });
    const { data: { subscription } } = sb.auth.onAuthStateChange((_e, session) => {
      if (session) {
        localStorage.setItem(TOKEN_KEY, session.access_token);
        localStorage.setItem(REFRESH_KEY, session.refresh_token);
        setToken(session.access_token);
        setRefreshToken(session.refresh_token);
      }
    });
    return () => { dead = true; subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Realtime de bajo coste: aplica fichajes y tareas en local, sin refetch ──
  useEffect(() => {
    if (!token || !SUPABASE_URL || !SUPABASE_ANON_KEY) return;
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    sb.realtime.setAuth(token);

    const channel = sb.channel('admin-clock-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clock_logs' }, (p) => {
        const row = p.new as any;
        if (!row?.worker_id) return;
        const log = serializeLogLocal(row);
        if (log.date !== overviewDate) return;
        setWorkers(prev => sortOverview(prev.map(w => {
          if (w.id !== row.worker_id) return w;
          const logs = applyLogFlags(
            [...w.logs.filter(l => l.id !== log.id), log].sort((a, b) => a.ts.localeCompare(b.ts))
          );
          return { ...w, logs, count: logs.filter(isEffective).length, state: lastStateLocal(logs) };
        })));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, (p) => {
        setJobsData(prev => {
          const next = p.eventType === 'DELETE'
            ? prev.filter(j => j.id !== (p.old as any)?.id)
            : [...prev.filter(j => j.id !== (p.new as any)?.id), { id: (p.new as any).id, data: (p.new as any).data, isOffice: isOfficeJobLocal((p.new as any).data, officeClientIds) }];
          const nowMin = overviewDate === madridDateStrLocal()
            ? madridNowMinutes()
            : (overviewDate < madridDateStrLocal() ? 1439 : 0);
          setWorkers(ws => sortOverview(ws.map(w => {
            const taskStart = computeTaskStart(next, w.id, overviewDate, w.officeStaff, officeClientIds);
            return { ...w, taskStart, taskDue: Boolean(taskStart && minutesOf(taskStart) <= nowMin) };
          })));
          return next;
        });
      })
      .subscribe();

    return () => { sb.removeChannel(channel); };
  }, [token, overviewDate, officeClientIds]);

  // Timer de 1 min: repinta contadores ("hace Xm") y detecta el cambio de día
  useEffect(() => {
    const iv = setInterval(() => {
      const d = madridDateStrLocal();
      if (d !== todayStr) {
        setTodayStr(d);
        if (overviewDate === todayStr) setOverviewDate(d);
        return;
      }
      setTick(t => t + 1);
    }, 60000);
    return () => clearInterval(iv);
  }, [todayStr, overviewDate]);

  // Sonda ligera cada 2 min: refetch solo si el conteo de fichajes difiere (solo en el día actual)
  useEffect(() => {
    if (!token) return;
    const iv = setInterval(async () => {
      if (overviewDate !== madridDateStrLocal()) return;
      try {
        const { count } = await apiCall({ action: 'count' });
        const total = workers.reduce((n, w) => n + w.logs.length, 0);
        if (total !== count) loadOverview();
      } catch { /* la sonda falla en silencio */ }
    }, 120000);
    return () => clearInterval(iv);
  }, [token, apiCall, loadOverview, workers, overviewDate]);

  const handleModalSubmit = async ({ type, ts, reason }: { type?: string; ts?: string; reason: string }) => {
    if (!modal) return;
    setSaving(true);
    try {
      if (modal.kind === 'add') {
        await apiCall({ action: 'add', workerId: modal.workerId, type, ts, reason });
      } else if (modal.kind === 'correct') {
        await apiCall({ action: 'correct', logId: modal.log!.id, ts, reason });
      } else {
        await apiCall({ action: 'void', logId: modal.log!.id, reason });
      }
      setModal(null);
      await Promise.all([loadHistory(), loadOverview()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    setToken(null);
  };

  if (!token) {
    return <AdminLogin onLogin={(t, email, rt) => {
      setToken(t);
      setAdminEmail(email);
      localStorage.setItem(TOKEN_KEY, t);
      if (rt) { localStorage.setItem(REFRESH_KEY, rt); setRefreshToken(rt); }
    }} />;
  }

  const navItems: { id: AdminView; label: string; icon: typeof Activity }[] = [
    { id: 'overview', label: 'En Curso', icon: Activity },
    { id: 'history', label: 'Historial', icon: CalendarDays },
    { id: 'export', label: 'Exportar', icon: FileDown },
    { id: 'settings', label: 'Ajustes', icon: Settings }
  ];

  const titles: Record<AdminView, string> = {
    overview: 'Registro en Curso',
    history: 'Historial de Fichajes',
    export: 'Exportación',
    settings: 'Ajustes'
  };

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden">
      {/* Sidebar oscuro como la app principal */}
      <aside className="w-20 bg-slate-900 flex flex-col items-center py-8 gap-8 shrink-0 z-50 shadow-2xl">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 shadow-sm">
          <Clock className="w-7 h-7 text-slate-900" />
        </div>
        <nav className="flex flex-col gap-4">
          {navItems.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                title={item.label}
                className={`p-3 rounded-xl transition-all flex justify-center ${
                  view === item.id
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-6 h-6" />
              </button>
            );
          })}
        </nav>
        <button
          onClick={handleLogout}
          title="Cerrar sesión"
          className="mt-auto p-3 rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white transition-all"
        >
          <LogOut className="w-5 h-5" />
        </button>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between shrink-0 z-20 shadow-sm">
          <div className="flex items-center gap-4">
            <h1 className="text-2xl font-black text-slate-900 italic uppercase tracking-tighter">
              {titles[view]}
            </h1>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-slate-500">
              Registro de Jornada
            </span>
          </div>
          {adminEmail && (
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">{adminEmail}</span>
          )}
        </header>

        <main className="flex-1 overflow-auto bg-slate-50">
          {error && (
            <div className="mx-6 mt-4 p-4 rounded-2xl bg-red-50 border border-red-100 text-xs font-bold text-red-600 flex items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0" />
              {error}
              <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-600">✕</button>
            </div>
          )}

          {view === 'overview' && (
            <OverviewPanel
              workers={workers}
              loading={overviewLoading}
              onRefresh={loadOverview}
              onOpenHistory={(id) => { setHistoryWorker(id); setView('history'); }}
              graceMin={graceMin}
              nowMin={overviewDate === todayStr ? madridNowMinutes() : (overviewDate < todayStr ? 1439 : 0)}
              date={overviewDate}
              onDateChange={setOverviewDate}
              onRemind={handleRemind}
              onAction={setModal}
            />
          )}
          {view === 'history' && (
            <HistoryPanel
              workers={workers}
              workerId={historyWorker}
              onWorkerChange={setHistoryWorker}
              month={historyMonth}
              onMonthChange={setHistoryMonth}
              logs={historyLogs}
              loading={historyLoading}
              onRefresh={loadHistory}
              onAction={setModal}
            />
          )}
          {view === 'export' && (
            <ExportPanel apiCall={apiCall} month={exportMonth} onMonthChange={setExportMonth} />
          )}
          {view === 'settings' && <SettingsPanel apiCall={apiCall} token={token} />}
        </main>
      </div>

      {modal && (
        <ActionModal modal={modal} onClose={() => setModal(null)} onSubmit={handleModalSubmit} saving={saving} />
      )}
    </div>
  );
}
