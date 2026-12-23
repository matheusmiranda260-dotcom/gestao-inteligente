import React, { useState, useEffect, useMemo } from 'react';
import type { Page, User } from '../types';
import {
    EPI_CATALOG,
    EpiRequest,
    loadEpiRequests,
    markEpiRequestDelivered,
    reopenEpiRequest,
    deleteEpiRequest,
    formatDateTimeBR,
} from '../services/epiRequestService';
import {
    SearchIcon,
    TrashIcon,
    PrinterIcon,
    CheckCircleIcon,
    ClockIcon,
} from './icons';

interface EpiRequestsManagerProps {
    setPage: (page: Page) => void;
    currentUser: User | null;
}

const EpiRequestsManager: React.FC<EpiRequestsManagerProps> = ({ currentUser }) => {
    const [requests, setRequests] = useState<EpiRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [statusTab, setStatusTab] = useState<'pendente' | 'entregue' | 'all'>('pendente');
    const [typeFilter, setTypeFilter] = useState<'all' | 'epi' | 'peca_ferramenta'>('all');
    const [itemFilter, setItemFilter] = useState<string>('ALL');
    const [searchTerm, setSearchTerm] = useState('');
    const [toast, setToast] = useState<string | null>(null);

    const showToast = (msg: string) => {
        setToast(msg);
        setTimeout(() => setToast(null), 3000);
    };

    const loadAll = async () => {
        setLoading(true);
        const list = await loadEpiRequests();
        setRequests(list);
        setLoading(false);
    };

    useEffect(() => {
        loadAll();
    }, []);

    const stats = useMemo(() => {
        const pending = requests.filter(r => r.status === 'pendente').length;
        const delivered = requests.filter(r => r.status === 'entregue').length;
        const todayStr = new Date().toISOString().slice(0, 10);
        const deliveredToday = requests.filter(
            r => r.status === 'entregue' && r.deliveredAt?.slice(0, 10) === todayStr
        ).length;
        return { pending, delivered, deliveredToday, total: requests.length };
    }, [requests]);

    const filtered = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return requests.filter(r => {
            const rType = r.requestType || 'epi';
            if (statusTab !== 'all' && r.status !== statusTab) return false;
            if (typeFilter !== 'all' && rType !== typeFilter) return false;
            if (itemFilter !== 'ALL' && r.item.toLowerCase() !== itemFilter.toLowerCase()) return false;
            if (q) {
                const hit =
                    r.employeeName.toLowerCase().includes(q) ||
                    r.item.toLowerCase().includes(q) ||
                    (r.sector || '').toLowerCase().includes(q) ||
                    (r.machine || '').toLowerCase().includes(q) ||
                    (r.notes || '').toLowerCase().includes(q);
                if (!hit) return false;
            }
            return true;
        });
    }, [requests, statusTab, typeFilter, itemFilter, searchTerm]);

    const handleDeliver = async (req: EpiRequest) => {
        const next = await markEpiRequestDelivered(req.id, currentUser?.username || 'Gestor');
        setRequests(next);
        showToast(`✅ ${req.quantity}x ${req.item} entregue para ${req.employeeName}!`);
    };

    const handleReopen = async (req: EpiRequest) => {
        const next = await reopenEpiRequest(req.id);
        setRequests(next);
        showToast(`Requisição de ${req.employeeName} reaberta como pendente.`);
    };

    const handleDelete = async (req: EpiRequest) => {
        if (!window.confirm(`Excluir a requisição de ${req.item} feita por ${req.employeeName}?`)) return;
        const next = await deleteEpiRequest(req.id);
        setRequests(next);
        showToast('Requisição excluída.');
    };

    const handlePrint = () => {
        const win = window.open('', '_blank', 'width=960,height=760');
        if (!win) return;
        const rowsHtml = filtered.map(r => {
            const reqDt = formatDateTimeBR(r.requestedAt);
            const delDt = r.deliveredAt ? formatDateTimeBR(r.deliveredAt) : null;
            return `
                <tr>
                    <td><strong>${r.employeeName}</strong><br/><span style="font-size:10px;color:#64748b">${r.sector || ''}</span></td>
                    <td><strong>${r.quantity}x ${r.item}</strong>${r.size ? ` (Tam: ${r.size})` : ''}${r.notes ? `<br/><span style="font-size:10px;color:#64748b">${r.notes}</span>` : ''}</td>
                    <td style="text-align:center">${reqDt.date} às ${reqDt.time}</td>
                    <td style="text-align:center">${r.status === 'entregue' ? `Entregue (${delDt?.date} ${delDt?.time})` : 'PENDENTE'}</td>
                    <td style="width:140px"></td>
                </tr>
            `;
        }).join('');

        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Requisições de EPI — Grupo Ita Aços</title>
                <style>
                    body { font-family: Arial, sans-serif; color: #1e293b; margin: 18px; font-size: 12px; }
                    h1 { margin: 0 0 4px; font-size: 16px; color: #0F3F5C; }
                    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
                    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
                    th { background: #0F3F5C; color: #fff; font-size: 11px; text-transform: uppercase; }
                </style>
            </head>
            <body>
                <h1>GRUPO ITA AÇOS — CONTROLE DE REQUISIÇÕES E ENTREGA DE EPI</h1>
                <div>Emissão: ${new Date().toLocaleDateString('pt-BR')} • Total listado: ${filtered.length}</div>
                <table>
                    <thead>
                        <tr>
                            <th>Colaborador</th>
                            <th>EPI Solicitado</th>
                            <th>Data / Hora Pedido</th>
                            <th>Status</th>
                            <th>Assinatura Receb.</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
                <script>window.onload = () => window.print();</script>
            </body>
            </html>
        `);
        win.document.close();
    };

    return (
        <div className="min-h-screen bg-[#F8FAFC] pb-16">
            {toast && (
                <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold shadow-lg flex items-center gap-2">
                    <CheckCircleIcon className="h-5 w-5" />
                    <span>{toast}</span>
                </div>
            )}

            {/* Header */}
            <header className="bg-gradient-to-r from-[#0F3F5C] to-[#1a557a] text-white px-4 sm:px-6 py-5 shadow-md">
                <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
                            Segurança do Trabalho • Controle de Entregas
                        </div>
                        <h1 className="text-xl sm:text-2xl font-extrabold !text-white">
                            🦺🔧 Requisições (EPI, Peças & Ferramentas)
                        </h1>
                        <p className="text-xs sm:text-sm text-sky-100/90 mt-0.5">
                            Acompanhe quem pediu, o que pediu, data e hora exata, e confirme a entrega
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={handlePrint}
                            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
                        >
                            <PrinterIcon className="h-4 w-4" />
                            <span>Imprimir</span>
                        </button>
                        <button
                            onClick={loadAll}
                            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold transition cursor-pointer"
                        >
                            🔄 Atualizar
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-4">
                {/* KPI Cards */}
                <div className="grid grid-cols-3 gap-3">
                    <div className="bg-white rounded-2xl border border-amber-200 p-3.5 shadow-xs">
                        <div className="text-[10px] font-black uppercase text-amber-700">Pendentes</div>
                        <div className="text-2xl font-black text-amber-600 mt-0.5">{stats.pending}</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 shadow-xs">
                        <div className="text-[10px] font-black uppercase text-emerald-700">Entregues Hoje</div>
                        <div className="text-2xl font-black text-emerald-600 mt-0.5">{stats.deliveredToday}</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                        <div className="text-[10px] font-black uppercase text-slate-500">Total Entregues</div>
                        <div className="text-2xl font-black text-slate-800 mt-0.5">{stats.delivered}</div>
                    </div>
                </div>

                {/* Filters */}
                <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs flex flex-col md:flex-row gap-2.5 md:items-center md:justify-between">
                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start">
                        <button
                            onClick={() => setStatusTab('pendente')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                statusTab === 'pendente' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-600'
                            }`}
                        >
                            ⏳ Pendentes ({stats.pending})
                        </button>
                        <button
                            onClick={() => setStatusTab('entregue')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                statusTab === 'entregue' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600'
                            }`}
                        >
                            ✅ Entregues ({stats.delivered})
                        </button>
                        <button
                            onClick={() => setStatusTab('all')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                statusTab === 'all' ? 'bg-[#0F3F5C] text-white shadow-xs' : 'text-slate-600'
                            }`}
                        >
                            Todas ({stats.total})
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                            <button
                                onClick={() => setTypeFilter('all')}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${typeFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'}`}
                            >
                                Tudo
                            </button>
                            <button
                                onClick={() => setTypeFilter('epi')}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${typeFilter === 'epi' ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-500'}`}
                            >
                                🦺 EPIs
                            </button>
                            <button
                                onClick={() => setTypeFilter('peca_ferramenta')}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${typeFilter === 'peca_ferramenta' ? 'bg-indigo-600 text-white shadow-2xs' : 'text-slate-500'}`}
                            >
                                🔧 Peças & Ferram.
                            </button>
                        </div>
                        <div className="relative flex-1 min-w-[180px]">
                            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                placeholder="Buscar colaborador, peça ou EPI..."
                                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-xl outline-none focus:border-[#0F3F5C]"
                            />
                        </div>
                        <select
                            value={itemFilter}
                            onChange={e => setItemFilter(e.target.value)}
                            className="px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-xl bg-white"
                        >
                            <option value="ALL">Todos EPIs</option>
                            {EPI_CATALOG.filter(c => c.id !== 'outro').map(c => (
                                <option key={c.id} value={c.label}>
                                    {c.emoji} {c.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* List */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                    {loading ? (
                        <div className="p-10 text-center text-slate-500 text-sm">Carregando requisições...</div>
                    ) : filtered.length === 0 ? (
                        <div className="p-10 text-center text-slate-400 text-sm font-semibold">
                            {statusTab === 'pendente'
                                ? '✅ Nenhuma requisição de EPI pendente!'
                                : 'Nenhuma requisição encontrada com os filtros atuais.'}
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {filtered.map(req => {
                                const reqDt = formatDateTimeBR(req.requestedAt);
                                const delDt = req.deliveredAt ? formatDateTimeBR(req.deliveredAt) : null;
                                const isPending = req.status === 'pendente';
                                const isPartTool = req.requestType === 'peca_ferramenta';
                                const catalogMatch = EPI_CATALOG.find(c => c.label.toLowerCase() === req.item.toLowerCase());

                                return (
                                    <div
                                        key={req.id}
                                        className={`p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                                            isPending
                                                ? req.priority === 'Urgente'
                                                    ? 'bg-rose-50/50 hover:bg-rose-50'
                                                    : 'bg-amber-50/40 hover:bg-amber-50/80'
                                                : 'hover:bg-slate-50'
                                        }`}
                                    >
                                        <div className="flex items-start gap-3 min-w-0 flex-1">
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 border ${
                                                isPending
                                                    ? isPartTool
                                                        ? 'bg-indigo-100 border-indigo-300'
                                                        : 'bg-amber-100 border-amber-300'
                                                    : 'bg-emerald-100 border-emerald-300'
                                            }`}>
                                                {isPartTool ? '🔧' : (catalogMatch?.emoji || '🦺')}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-black text-sm text-slate-900">
                                                        {req.employeeName}
                                                    </span>
                                                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                                                        isPartTool
                                                            ? 'bg-indigo-100 text-indigo-800'
                                                            : 'bg-amber-100 text-amber-900'
                                                    }`}>
                                                        {isPartTool ? '🔧 Peça / Ferramenta' : '🦺 EPI'}
                                                    </span>
                                                    {req.priority === 'Urgente' && isPending && (
                                                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-rose-600 text-white animate-pulse">
                                                            🚨 URGENTE
                                                        </span>
                                                    )}
                                                    {req.machine && (
                                                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-[#0F3F5C]">
                                                            ⚙️ {req.machine}
                                                        </span>
                                                    )}
                                                    {req.sector && (
                                                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                                            {req.sector}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-sm font-extrabold text-[#0F3F5C] mt-0.5">
                                                    {req.quantity}x {req.item}
                                                    {req.size && <span className="ml-1.5 text-xs bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded text-sky-800">Tam: {req.size}</span>}
                                                </div>
                                                {req.notes && (
                                                    <div className="text-xs text-slate-500 mt-0.5">Obs: {req.notes}</div>
                                                )}
                                                <div className="flex items-center gap-3 flex-wrap mt-1 text-[11px] font-semibold text-slate-500">
                                                    <span className="inline-flex items-center gap-1">
                                                        <ClockIcon className="h-3.5 w-3.5 text-slate-400" />
                                                        Pedido: <strong className="text-slate-700">{reqDt.date} às {reqDt.time}</strong>
                                                    </span>
                                                    {delDt && (
                                                        <span className="text-emerald-700">
                                                            ✅ Entregue: <strong>{delDt.date} às {delDt.time}</strong> ({req.deliveredBy})
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                            {isPending ? (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeliver(req)}
                                                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase shadow-sm active:scale-95 transition cursor-pointer flex items-center gap-1.5"
                                                >
                                                    <CheckCircleIcon className="h-4 w-4" />
                                                    <span>Entregar</span>
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleReopen(req)}
                                                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px] transition cursor-pointer"
                                                >
                                                    Reabrir
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(req)}
                                                className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                                title="Excluir requisição"
                                            >
                                                <TrashIcon className="h-4 w-4" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default EpiRequestsManager;
