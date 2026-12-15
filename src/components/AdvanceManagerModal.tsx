import { useMemo, useState } from 'react';
import { X, Plus, Trash2, Wallet } from 'lucide-react';
import { Worker } from '../lib/types';
import { getWorkerDisplayName } from '../lib/utils';

interface PendingCell { month: string; amount: number; paid: boolean }
interface AdvanceLoan { id: string; date: string; amount: number; note?: string }

interface AdvanceManagerModalProps {
  worker: Worker;
  pendingCells: PendingCell[]; // Cuotas pendientes de descontar (naranjas y verdes) desde dic-2026
  defaultStartMonth: string; // Mes seleccionado en la parrilla (YYYY-MM)
  onSave: (schedule: { month: string; amount: number }[], loans: AdvanceLoan[]) => void;
  onClose: () => void;
}

const MONTH_NAMES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PRIOR_LOAN_ID = 'prior-dec2026';

const formatMonth = (yyyyMM: string) => {
  const [y, m] = yyyyMM.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};

const nextMonth = (yyyyMM: string) => {
  const [y, m] = yyyyMM.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

const formatDateES = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export default function AdvanceManagerModal({ worker, pendingCells, defaultStartMonth, onSave, onClose }: AdvanceManagerModalProps) {
  // "Anticipo previo": suma de las cuotas existentes (dic-2026+), se anota una sola vez en el historial
  const priorLoan = useMemo<AdvanceLoan | null>(() => {
    const cellsSum = pendingCells.reduce((s, c) => s + c.amount, 0);
    const alreadyRecorded = (worker.advanceLoans || []).some(l => l.id === PRIOR_LOAN_ID);
    if (cellsSum > 0 && !alreadyRecorded) {
      return { id: PRIOR_LOAN_ID, date: '2026-12-01', amount: cellsSum, note: 'Anticipo previo' };
    }
    return null;
  }, []);

  const [historyLoans, setHistoryLoans] = useState<AdvanceLoan[]>(() =>
    priorLoan ? [priorLoan, ...(worker.advanceLoans || [])] : (worker.advanceLoans || [])
  );
  const [draftLoans, setDraftLoans] = useState<{ date: string; amount: number }[]>([]);
  const [newAmount, setNewAmount] = useState('');
  const [months, setMonths] = useState(Math.max(1, pendingCells.length));
  const [startMonth, setStartMonth] = useState(pendingCells[0]?.month || defaultStartMonth);
  // La vista previa arranca con las cuotas tal como están; solo se regenera al tocar controles
  const [schedule, setSchedule] = useState<{ month: string; amount: number }[]>(() =>
    pendingCells.map(c => ({ month: c.month, amount: c.amount }))
  );

  const cellsPending = pendingCells.reduce((s, c) => s + c.amount, 0);
  const draftPending = draftLoans.reduce((s, l) => s + l.amount, 0);
  const pending = cellsPending + draftPending;

  const regenerate = (nMonths: number, from: string, total: number) => {
    if (total <= 0 || nMonths < 1 || !from) { setSchedule([]); return; }
    const slots: string[] = [];
    let m = from;
    while (slots.length < nMonths) {
      slots.push(m);
      m = nextMonth(m);
    }
    const base = Math.floor(total / slots.length);
    const rem = total - base * slots.length;
    setSchedule(slots.map((month, i) => ({ month, amount: base + (i === slots.length - 1 ? rem : 0) })));
  };

  const scheduleTotal = schedule.reduce((s, e) => s + e.amount, 0);
  const scheduleDiff = pending - scheduleTotal; // Debe ser 0 para poder guardar

  const addLoan = () => {
    const amount = parseInt(newAmount.replace(/[^0-9]/g, ''), 10);
    if (!amount || amount <= 0) return;
    const date = new Date().toISOString().slice(0, 10);
    const updated = [...draftLoans, { date, amount }];
    setDraftLoans(updated);
    setNewAmount('');
    // Al añadir un anticipo se redistribuye el total (sumado a lo que ya debía)
    regenerate(months, startMonth, cellsPending + updated.reduce((s, l) => s + l.amount, 0));
  };

  const removeDraftLoan = (index: number) => {
    const updated = draftLoans.filter((_, j) => j !== index);
    setDraftLoans(updated);
    regenerate(months, startMonth, cellsPending + updated.reduce((s, l) => s + l.amount, 0));
  };

  const setScheduleAmount = (month: string, value: string) => {
    const amount = parseInt(value.replace(/[^0-9]/g, ''), 10) || 0;
    setSchedule(prev => prev.map(e => e.month === month ? { ...e, amount } : e));
  };

  const loansChanged = JSON.stringify(historyLoans) !== JSON.stringify(priorLoan ? [priorLoan, ...(worker.advanceLoans || [])] : (worker.advanceLoans || []));
  const canSave = pending === 0 ? loansChanged || draftLoans.length > 0 : scheduleDiff === 0 && schedule.length > 0;

  return (
    <div className="fixed inset-0 z-[400] bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-lg rounded-[32px] p-8 shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-xl font-black text-slate-900 uppercase italic tracking-tighter flex items-center gap-2">
              <Wallet className="w-5 h-5 text-orange-500" /> Anticipos
            </h3>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">{getWorkerDisplayName(worker)}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-100 transition-colors"><X className="w-5 h-5 text-slate-400" /></button>
        </div>

        {/* Pendiente */}
        <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-5">
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] font-black text-orange-600 uppercase tracking-widest">Pendiente de descontar</span>
            <span className="text-2xl font-black text-orange-700">{pending}€</span>
          </div>
          {(pendingCells.length > 0 || draftLoans.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {pendingCells.map(c => (
                <span key={c.month} className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${c.paid ? 'bg-green-50 border-green-300 text-green-700' : 'bg-white border-orange-200 text-orange-700'}`}>
                  {formatMonth(c.month)}: {c.amount}€{c.paid ? ' ✓' : ''}
                </span>
              ))}
              {draftLoans.map((l, i) => (
                <span key={i} className="text-[10px] font-bold bg-orange-200 border border-orange-300 text-orange-800 px-2 py-0.5 rounded-lg flex items-center gap-1">
                  +{l.amount}€ nuevo
                  <button onClick={() => removeDraftLoan(i)} className="hover:text-red-600"><X className="w-2.5 h-2.5" /></button>
                </span>
              ))}
            </div>
          )}
          <p className="text-[9px] text-slate-400 mt-2 font-bold">Suma las cuotas naranjas y verdes desde dic-2026. Nov-2026 y anteriores no se tocan.</p>
        </div>

        {/* Nuevo anticipo */}
        <div className="mb-5">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Nuevo anticipo</label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              placeholder="Importe €"
              value={newAmount}
              onChange={e => setNewAmount(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
              onKeyDown={e => e.key === 'Enter' && addLoan()}
              className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 font-bold text-slate-700 focus:ring-2 focus:ring-orange-400 outline-none text-sm"
            />
            <button
              onClick={addLoan}
              disabled={!newAmount}
              className="px-4 py-2.5 bg-orange-500 text-white rounded-xl font-black text-xs uppercase tracking-widest hover:bg-orange-600 disabled:opacity-40 transition-all flex items-center gap-1"
            >
              <Plus className="w-4 h-4" /> Añadir
            </button>
          </div>
        </div>

        {/* Reparto */}
        {pending > 0 && (
          <div className="mb-5 bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Repartir pendiente</label>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <span className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Desde</span>
                <input
                  type="month"
                  min="2026-12"
                  value={startMonth}
                  onChange={e => { setStartMonth(e.target.value); regenerate(months, e.target.value, pending); }}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-700 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
              <div>
                <span className="text-[9px] font-bold text-slate-400 uppercase block mb-1">En meses</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={months}
                  onChange={e => {
                    const v = Math.max(1, Math.min(24, parseInt(e.target.value) || 1));
                    setMonths(v);
                    regenerate(v, startMonth, pending);
                  }}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-700 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>
            {/* Cuotas editables: la suma debe cuadrar con el pendiente */}
            <div className="space-y-1.5">
              {schedule.map(s => (
                <div key={s.month} className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-blue-800 bg-blue-100 border border-blue-200 px-2 py-1 rounded-lg w-24 text-center uppercase">{formatMonth(s.month)}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={s.amount}
                    onChange={e => setScheduleAmount(s.month, e.target.value)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-1 font-bold text-slate-700 text-xs focus:ring-2 focus:ring-blue-500 outline-none text-right"
                  />
                  <span className="text-[10px] font-bold text-slate-400">€</span>
                  <button onClick={() => setSchedule(prev => prev.filter(e => e.month !== s.month))} className="text-slate-300 hover:text-red-500 p-1" title="Quitar cuota"><Trash2 className="w-3 h-3" /></button>
                </div>
              ))}
            </div>
            {scheduleDiff !== 0 && (
              <p className={`text-[10px] font-bold mt-2 ${scheduleDiff > 0 ? 'text-amber-600' : 'text-red-600'}`}>
                {scheduleDiff > 0 ? `Faltan ${scheduleDiff}€ por repartir` : `Te pasas ${-scheduleDiff}€ sobre el pendiente`}
              </p>
            )}
            <p className="text-[9px] text-slate-400 mt-2 font-bold">Cada mes conserva el color que tenía: verde = ingresado, naranja = solicitado.</p>
          </div>
        )}

        {/* Historial */}
        {historyLoans.length > 0 && (
          <div className="mb-5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Historial de anticipos</label>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {historyLoans.map(l => (
                <div key={l.id} className={`flex items-center justify-between text-xs border rounded-lg px-3 py-1.5 ${l.id === PRIOR_LOAN_ID ? 'bg-violet-50 border-violet-200' : 'bg-slate-50 border-slate-100'}`}>
                  <span className="font-bold text-slate-600">
                    {l.id === PRIOR_LOAN_ID ? (l.note || 'Anticipo previo') : formatDateES(l.date)}
                  </span>
                  <span className="font-black text-slate-900 flex items-center gap-2">
                    {l.amount}€
                    {l.id !== PRIOR_LOAN_ID && (
                      <button onClick={() => setHistoryLoans(historyLoans.filter(x => x.id !== l.id))} className="text-slate-300 hover:text-red-500" title="Quitar del historial"><Trash2 className="w-3 h-3" /></button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Acciones */}
        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
          <button onClick={onClose} className="px-6 py-3 bg-slate-100 text-slate-500 rounded-xl font-black text-xs uppercase tracking-widest hover:bg-slate-200 transition-all">Cancelar</button>
          <button
            onClick={() => {
              const loans = [...historyLoans, ...draftLoans.map((l, i) => ({ id: `loan-${Date.now()}-${i}`, ...l }))];
              onSave(schedule, loans);
            }}
            disabled={!canSave}
            className="px-8 py-3 bg-slate-900 text-white rounded-xl font-black text-xs uppercase tracking-widest hover:bg-slate-800 disabled:opacity-40 transition-all shadow-lg shadow-slate-200"
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
