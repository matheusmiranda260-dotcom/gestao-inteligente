import React, { useState, useEffect, useMemo } from 'react';
import type { User } from '../types';
import {
    TREFILA_MAINTENANCE_ACTIVITIES,
    FREQUENCY_LABELS,
    DEFAULT_MAINTENANCE_CONFIG,
    MaintenanceActivity,
    MaintenanceLogEntry,
    MaintenanceMonthMap,
    MaintenanceRole,
    MaintenanceScheduleConfig,
    MaintenanceStatus,
    fetchMaintenanceConfig,
    saveMaintenanceConfig,
    fetchMaintenanceMonth,
    fetchMaintenanceMonths,
    upsertMaintenanceEntries,
    removeMaintenanceEntry,
    makeLogKey,
    getLocalDateStr,
    getMonthKeyFromDate,
    getWeekBounds,
    parseLocalDate,
    isActivityDueOnDate,
    isActivityCompletedInPeriod,
    getAvailableMonths,
} from '../services/maintenanceService';

interface MaintenanceManagerProps {
    currentUser: User | null;
}

const WEEKDAY_NAMES_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_NAMES_FULL = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

const formatDateBr = (dateStr: string): string => {
    if (!dateStr || !dateStr.includes('-')) return dateStr || '-';
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
};

const getDaysInMonth = (monthKey: string): { day: number; dateStr: string; dow: number; isSunday: boolean }[] => {
    const [y, m] = monthKey.split('-').map(Number);
    const totalDays = new Date(y, m, 0).getDate();
    const list = [];
    for (let day = 1; day <= totalDays; day++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dow = new Date(y, m - 1, day, 12, 0, 0).getDay();
        list.push({ day, dateStr, dow, isSunday: dow === 0 });
    }
    return list;
};

const MaintenanceManager: React.FC<MaintenanceManagerProps> = ({ currentUser }) => {
    const todayStr = getLocalDateStr();
    const currentMonthKey = getMonthKeyFromDate(todayStr);

    const [activeTab, setActiveTab] = useState<'cobranca' | 'cronograma' | 'matriz' | 'config'>('cobranca');
    const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
    const [selectedWeekRef, setSelectedWeekRef] = useState<string>(todayStr);
    const [roleFilter, setRoleFilter] = useState<'ALL' | MaintenanceRole>('ALL');
    const [logs, setLogs] = useState<MaintenanceMonthMap>({});
    const [config, setConfig] = useState<MaintenanceScheduleConfig>(DEFAULT_MAINTENANCE_CONFIG);
    const [loading, setLoading] = useState<boolean>(true);
    const [saving, setSaving] = useState<boolean>(false);

    // Modal de edição de célula (lançar / editar / observação)
    const [editingCell, setEditingCell] = useState<{
        activity: MaintenanceActivity;
        dateStr: string;
        status: MaintenanceStatus;
        notes: string;
        performedBy: string;
    } | null>(null);

    // Modal de preenchimento rápido retroativo
    const [showRetroModal, setShowRetroModal] = useState<boolean>(false);
    const [retroStartDay, setRetroStartDay] = useState<number>(1);
    const [retroEndDay, setRetroEndDay] = useState<number>(31);
    const [retroRole, setRetroRole] = useState<'ALL' | MaintenanceRole>('ALL');
    const [retroStatus, setRetroStatus] = useState<MaintenanceStatus>('ok');
    const [retroIncludeWeeklyMonthly, setRetroIncludeWeeklyMonthly] = useState<boolean>(true);
    const [retroPerformedBy, setRetroPerformedBy] = useState<string>(currentUser?.username || 'Gestão');

    const availableMonths = useMemo(() => getAvailableMonths(), []);
    const isGestor =
        currentUser?.role === 'admin' ||
        currentUser?.role === 'gestor' ||
        currentUser?.username?.toLowerCase() === 'admin';

    // Carregar configuração + mês selecionado + mês atual (para o painel de cobrança e semana)
    const loadData = async (monthToLoad: string, weekRef: string) => {
        setLoading(true);
        try {
            const weekBounds = getWeekBounds(weekRef);
            const monthsNeeded = [
                monthToLoad,
                currentMonthKey,
                getMonthKeyFromDate(weekBounds.start),
                getMonthKeyFromDate(weekBounds.end),
            ];
            const [cfg, combinedLogs] = await Promise.all([
                fetchMaintenanceConfig(),
                fetchMaintenanceMonths(monthsNeeded),
            ]);
            setConfig(cfg);
            setLogs(combinedLogs);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData(selectedMonth, selectedWeekRef);
    }, [selectedMonth, selectedWeekRef]);

    const daysInSelectedMonth = useMemo(() => getDaysInMonth(selectedMonth), [selectedMonth]);

    const filteredActivities = useMemo(() => {
        if (roleFilter === 'ALL') return TREFILA_MAINTENANCE_ACTIVITIES;
        return TREFILA_MAINTENANCE_ACTIVITIES.filter(a => a.role === roleFilter);
    }, [roleFilter]);

    // Cálculo de cobranças / pendências para hoje (Operador e Mecânico)
    const cobrancaData = useMemo(() => {
        const refDate = todayStr;
        const operatorDue: { activity: MaintenanceActivity; done: MaintenanceLogEntry | null }[] = [];
        const mechanicDue: { activity: MaintenanceActivity; done: MaintenanceLogEntry | null }[] = [];

        TREFILA_MAINTENANCE_ACTIVITIES.forEach(act => {
            const due = isActivityDueOnDate(act, refDate, config);
            const done = isActivityCompletedInPeriod(act, refDate, logs);
            // Mesmo no fim de semana, mostrar as atividades semanais/mensais/semestrais/anuais pendentes do período
            const isPeriodicPending =
                !done &&
                (act.frequency === 'semanal' ||
                    act.frequency === 'mensal' ||
                    (act.frequency === 'semestral' && config.semestralMonths.includes(Number(refDate.slice(5, 7)))) ||
                    (act.frequency === 'anual' && Number(refDate.slice(5, 7)) === config.annualMonth));

            if (due || done || isPeriodicPending) {
                if (act.role === 'OPERADOR') operatorDue.push({ activity: act, done });
                else mechanicDue.push({ activity: act, done });
            }
        });

        const allLogEntries = Object.values(logs) as MaintenanceLogEntry[];
        const nokEntries = allLogEntries
            .filter(e => e.status === 'nok' && e.date.startsWith(selectedMonth))
            .sort((a, b) => b.date.localeCompare(a.date));

        const totalDoneMonth = allLogEntries.filter(
            e => e.date.startsWith(selectedMonth) && e.status === 'ok'
        ).length;

        return {
            operatorDue,
            mechanicDue,
            operatorPendingCount: operatorDue.filter(x => !x.done).length,
            mechanicPendingCount: mechanicDue.filter(x => !x.done).length,
            nokEntries,
            totalDoneMonth,
        };
    }, [logs, config, todayStr, selectedMonth]);

    const handleQuickMark = async (
        activity: MaintenanceActivity,
        dateStr: string,
        status: MaintenanceStatus,
        notes = ''
    ) => {
        setSaving(true);
        try {
            const entry: MaintenanceLogEntry = {
                activityId: activity.id,
                date: dateStr,
                status,
                performedBy: currentUser?.username || 'Usuário',
                performedAt: new Date().toISOString(),
                notes: notes.trim() || undefined,
                isRetroactive: dateStr < todayStr,
            };
            const updated = await upsertMaintenanceEntries([entry], logs);
            setLogs(updated);
        } finally {
            setSaving(false);
        }
    };

    const handleSaveEditingCell = async () => {
        if (!editingCell) return;
        setSaving(true);
        try {
            const entry: MaintenanceLogEntry = {
                activityId: editingCell.activity.id,
                date: editingCell.dateStr,
                status: editingCell.status,
                performedBy: editingCell.performedBy.trim() || currentUser?.username || 'Usuário',
                performedAt: new Date().toISOString(),
                notes: editingCell.notes.trim() || undefined,
                isRetroactive: editingCell.dateStr < todayStr,
            };
            const updated = await upsertMaintenanceEntries([entry], logs);
            setLogs(updated);
            setEditingCell(null);
        } finally {
            setSaving(false);
        }
    };

    const handleClearEditingCell = async () => {
        if (!editingCell) return;
        setSaving(true);
        try {
            const updated = await removeMaintenanceEntry(editingCell.activity.id, editingCell.dateStr, logs);
            setLogs(updated);
            setEditingCell(null);
        } finally {
            setSaving(false);
        }
    };

    // Preenchimento rápido retroativo (para regularizar meses de Jun/2026 até hoje)
    const handleApplyRetroBatch = async () => {
        setSaving(true);
        try {
            const maxDay = daysInSelectedMonth.length;
            const dStart = Math.max(1, Math.min(retroStartDay, maxDay));
            const dEnd = Math.max(dStart, Math.min(retroEndDay, maxDay));
            const entries: MaintenanceLogEntry[] = [];
            const nowIso = new Date().toISOString();
            const monthNum = Number(selectedMonth.slice(5, 7));

            const targetActivities = TREFILA_MAINTENANCE_ACTIVITIES.filter(
                a => retroRole === 'ALL' || a.role === retroRole
            );

            // Rastrear semanas já lançadas para atividades semanais
            const markedWeeks = new Set<string>();
            const markedMonthly = new Set<string>();

            for (const dayInfo of daysInSelectedMonth) {
                if (dayInfo.day < dStart || dayInfo.day > dEnd) continue;
                if (dayInfo.isSunday || dayInfo.dow === 6) continue; // Apenas Seg a Sex

                const weekKey = getWeekBounds(dayInfo.dateStr).start;

                for (const act of targetActivities) {
                    if (act.frequency === 'turno_8h' || act.frequency === 'diario') {
                        entries.push({
                            activityId: act.id,
                            date: dayInfo.dateStr,
                            status: retroStatus,
                            performedBy: retroPerformedBy.trim() || currentUser?.username || 'Gestão',
                            performedAt: nowIso,
                            isRetroactive: dayInfo.dateStr < todayStr,
                        });
                    } else if (retroIncludeWeeklyMonthly && act.frequency === 'semanal') {
                        const wkId = `${act.id}|${weekKey}`;
                        if (!markedWeeks.has(wkId) && dayInfo.dow >= config.weeklyDueDay) {
                            markedWeeks.add(wkId);
                            entries.push({
                                activityId: act.id,
                                date: dayInfo.dateStr,
                                status: retroStatus,
                                performedBy: retroPerformedBy.trim() || currentUser?.username || 'Gestão',
                                performedAt: nowIso,
                                isRetroactive: dayInfo.dateStr < todayStr,
                            });
                        }
                    } else if (retroIncludeWeeklyMonthly && act.frequency === 'mensal') {
                        if (!markedMonthly.has(act.id)) {
                            markedMonthly.add(act.id);
                            entries.push({
                                activityId: act.id,
                                date: dayInfo.dateStr,
                                status: retroStatus,
                                performedBy: retroPerformedBy.trim() || currentUser?.username || 'Gestão',
                                performedAt: nowIso,
                                isRetroactive: dayInfo.dateStr < todayStr,
                            });
                        }
                    } else if (
                        retroIncludeWeeklyMonthly &&
                        act.frequency === 'semestral' &&
                        config.semestralMonths.includes(monthNum)
                    ) {
                        if (!markedMonthly.has(act.id)) {
                            markedMonthly.add(act.id);
                            entries.push({
                                activityId: act.id,
                                date: dayInfo.dateStr,
                                status: retroStatus,
                                performedBy: retroPerformedBy.trim() || currentUser?.username || 'Gestão',
                                performedAt: nowIso,
                                isRetroactive: dayInfo.dateStr < todayStr,
                            });
                        }
                    } else if (
                        retroIncludeWeeklyMonthly &&
                        act.frequency === 'anual' &&
                        monthNum === config.annualMonth
                    ) {
                        if (!markedMonthly.has(act.id)) {
                            markedMonthly.add(act.id);
                            entries.push({
                                activityId: act.id,
                                date: dayInfo.dateStr,
                                status: retroStatus,
                                performedBy: retroPerformedBy.trim() || currentUser?.username || 'Gestão',
                                performedAt: nowIso,
                                isRetroactive: dayInfo.dateStr < todayStr,
                            });
                        }
                    }
                }
            }

            if (entries.length > 0) {
                const updated = await upsertMaintenanceEntries(entries, logs);
                setLogs(updated);
            }
            setShowRetroModal(false);
        } finally {
            setSaving(false);
        }
    };

    const handleSaveConfig = async () => {
        setSaving(true);
        try {
            await saveMaintenanceConfig(config);
            alert('Configurações de cobrança salvas com sucesso!');
        } finally {
            setSaving(false);
        }
    };

    // =========================================================================
    // IMPRESSÃO: RELATÓRIO SEMANAL (Seg–Sáb)
    // =========================================================================
    const handlePrintWeeklyReport = () => {
        const week = getWeekBounds(selectedWeekRef);
        const logoUrl = `${window.location.origin}/ita-acos-logo.png`;
        const escapeHtml = (s: string) =>
            String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const activitiesToPrint = filteredActivities;
        const weekNotes: { date: string; activity: string; role: string; status: string; notes: string; by: string }[] = [];

        const rowsHtml = activitiesToPrint
            .map(act => {
                const cells = week.days
                    .map(dStr => {
                        const entry = logs[makeLogKey(act.id, dStr)];
                        if (!entry) return `<td class="cell-empty"></td>`;
                        if (entry.notes || entry.status === 'nok') {
                            weekNotes.push({
                                date: formatDateBr(dStr),
                                activity: `${act.number} - ${act.title}`,
                                role: act.role,
                                status: entry.status === 'ok' ? 'Conforme' : entry.status === 'nok' ? 'Não Conforme' : 'Parada',
                                notes: entry.notes || 'Sem observação',
                                by: entry.performedBy,
                            });
                        }
                        if (entry.status === 'ok') return `<td class="cell-ok">✓</td>`;
                        if (entry.status === 'nok') return `<td class="cell-nok">✗</td>`;
                        return `<td class="cell-stop">—</td>`;
                    })
                    .join('');

                const roleClass = act.role === 'OPERADOR' ? 'badge-op' : 'badge-mec';
                return `
                    <tr>
                        <td class="col-num">${act.number}</td>
                        <td class="col-act">${escapeHtml(act.title)}</td>
                        <td class="col-freq">${FREQUENCY_LABELS[act.frequency]}</td>
                        <td class="col-role"><span class="${roleClass}">${act.role}</span></td>
                        ${cells}
                    </tr>
                `;
            })
            .join('');

        const dayHeaders = week.days
            .map(dStr => {
                const d = parseLocalDate(dStr);
                return `<th>${WEEKDAY_NAMES_SHORT[d.getDay()]}<br/><span style="font-size:9px;font-weight:400;">${dStr.slice(8, 10)}/${dStr.slice(5, 7)}</span></th>`;
            })
            .join('');

        const notesHtml =
            weekNotes.length > 0
                ? `<div class="notes-box">
                        <div class="notes-title">OCORRÊNCIAS / OBSERVAÇÕES DA SEMANA</div>
                        ${weekNotes
                            .map(
                                n =>
                                    `<div class="note-line"><strong>${n.date}</strong> [${escapeHtml(n.status)}] <em>${escapeHtml(n.activity)}</em> (${escapeHtml(n.by)}): ${escapeHtml(n.notes)}</div>`
                            )
                            .join('')}
                   </div>`
                : `<div class="notes-box"><div class="notes-title">OCORRÊNCIAS / OBSERVAÇÕES DA SEMANA</div><div class="note-line" style="color:#64748b;">Nenhuma ocorrência ou não conformidade registrada nesta semana.</div></div>`;

        const win = window.open('', '_blank', 'width=1100,height=800');
        if (!win) {
            alert('Permita pop-ups no navegador para abrir o relatório de impressão.');
            return;
        }

        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Relatório Semanal de Manutenção - Trefila (${formatDateBr(week.start)} a ${formatDateBr(week.end)})</title>
                <style>
                    @page { size: A4 landscape; margin: 8mm; }
                    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    body { font-family: Arial, Helvetica, sans-serif; margin: 0; color: #0f172a; font-size: 10px; }
                    .hdr { display: flex; border: 1.5px solid #002060; margin-bottom: 8px; }
                    .hdr-logo { width: 170px; padding: 6px 10px; display: flex; align-items: center; justify-content: center; border-right: 1.5px solid #002060; }
                    .hdr-logo img { max-width: 145px; max-height: 48px; object-fit: contain; }
                    .hdr-center { flex: 1; display: flex; flex-direction: column; }
                    .hdr-title { background: #002060; color: #fff; font-weight: 900; font-size: 13px; text-align: center; padding: 6px; letter-spacing: 0.5px; }
                    .hdr-sub { background: #fff7ed; color: #9a3412; font-weight: 700; font-size: 10px; text-align: center; padding: 4px; border-top: 1px solid #002060; }
                    .hdr-right { width: 220px; border-left: 1.5px solid #002060; padding: 6px 8px; font-size: 9.5px; display: flex; flex-direction: column; justify-content: center; text-align: center; background: #f8fafc; }
                    table { width: 100%; border-collapse: collapse; }
                    th, td { border: 1px solid #94a3b8; padding: 3px 5px; }
                    thead th { background: #002060; color: #fff; font-weight: 700; font-size: 9.5px; text-align: center; }
                    .col-num { width: 26px; text-align: center; font-weight: 700; background: #f8fafc; }
                    .col-act { text-align: left; font-weight: 600; }
                    .col-freq { width: 64px; text-align: center; font-size: 9px; }
                    .col-role { width: 76px; text-align: center; }
                    .badge-op { background: #dbeafe; color: #1e3a8a; padding: 1px 5px; border-radius: 3px; font-weight: 800; font-size: 8.5px; }
                    .badge-mec { background: #ffedd5; color: #9a3412; padding: 1px 5px; border-radius: 3px; font-weight: 800; font-size: 8.5px; }
                    .cell-ok { text-align: center; font-weight: 900; font-size: 13px; color: #15803d; background: #dcfce7; width: 46px; }
                    .cell-nok { text-align: center; font-weight: 900; font-size: 13px; color: #b91c1c; background: #fee2e2; width: 46px; }
                    .cell-stop { text-align: center; font-weight: 900; font-size: 12px; color: #475569; background: #f1f5f9; width: 46px; }
                    .cell-empty { width: 46px; }
                    .notes-box { border: 1px solid #94a3b8; margin-top: 8px; padding: 6px 8px; background: #f8fafc; }
                    .notes-title { font-weight: 800; font-size: 9.5px; color: #002060; margin-bottom: 4px; }
                    .note-line { font-size: 9px; margin-bottom: 2px; }
                    .footer-sig { display: flex; gap: 10px; margin-top: 8px; }
                    .sig-box { flex: 1; border: 1px solid #94a3b8; padding: 6px 8px; text-align: center; }
                    .sig-title { font-weight: 800; color: #002060; font-size: 9px; margin-bottom: 16px; }
                    .sig-line { border-top: 1px solid #334155; padding-top: 3px; font-size: 8.5px; color: #475569; }
                    .legend { font-size: 8.5px; margin-top: 6px; color: #334155; }
                </style>
            </head>
            <body>
                <div class="hdr">
                    <div class="hdr-logo"><img src="${logoUrl}" alt="ITA AÇOS" /></div>
                    <div class="hdr-center">
                        <div class="hdr-title">TREFILADORA DHALMAR DHTRF - RELATÓRIO SEMANAL DE MANUTENÇÃO</div>
                        <div class="hdr-sub">PLANO DE MANUTENÇÃO PREVENTIVA &nbsp;|&nbsp; FILTRO: ${roleFilter === 'ALL' ? 'OPERADOR E MECÂNICO' : roleFilter}</div>
                    </div>
                    <div class="hdr-right">
                        <div style="font-weight:800;color:#002060;">SEMANA: ${formatDateBr(week.start)} a ${formatDateBr(week.end)}</div>
                        <div>Manual Ref.: DHTRF - V1.0.0</div>
                        <div>Emitido em: ${new Date().toLocaleDateString('pt-BR')}</div>
                    </div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th style="text-align:left;">ATIVIDADE DE INSPEÇÃO / MANUTENÇÃO</th>
                            <th>PERÍODO</th>
                            <th>RESP.</th>
                            ${dayHeaders}
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>

                ${notesHtml}

                <div class="legend">
                    <strong>LEGENDA:</strong> [ ✓ ] Conforme / Executado &nbsp;&nbsp;|&nbsp;&nbsp; [ ✗ ] Não Conforme (Abrir OS) &nbsp;&nbsp;|&nbsp;&nbsp; [ — ] Máquina Parada / Sem Turno
                </div>

                <div class="footer-sig">
                    <div class="sig-box">
                        <div class="sig-title">VISTO DO OPERADOR</div>
                        <div class="sig-line">Assinatura &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Data: ____/____/202__</div>
                    </div>
                    <div class="sig-box">
                        <div class="sig-title">VISTO DO MECÂNICO / MANUTENÇÃO</div>
                        <div class="sig-line">Assinatura &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Data: ____/____/202__</div>
                    </div>
                    <div class="sig-box">
                        <div class="sig-title">VISTO GESTÃO / SUPERVISÃO</div>
                        <div class="sig-line">Assinatura &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Data: ____/____/202__</div>
                    </div>
                </div>

                <script>
                    window.onload = function() { setTimeout(function() { window.focus(); window.print(); }, 300); };
                </script>
            </body>
            </html>
        `);
        win.document.close();
    };

    // =========================================================================
    // IMPRESSÃO: FOLHA MENSAL (1 a 31 — estilo PDF oficial Grupo Ita Aços)
    // =========================================================================
    const handlePrintMonthlyReport = () => {
        const logoUrl = `${window.location.origin}/ita-acos-logo.png`;
        const monthObj = availableMonths.find(m => m.key === selectedMonth);
        const monthLabel = (monthObj?.label || selectedMonth).toUpperCase();
        const escapeHtml = (s: string) =>
            String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const days = daysInSelectedMonth;
        const dayColsHeader = Array.from({ length: 31 }, (_, idx) => {
            const dNum = idx + 1;
            const info = days.find(d => d.day === dNum);
            if (!info) return `<th style="background:#cbd5e1;color:#475569;width:19px;">${dNum}</th>`;
            if (info.isSunday) return `<th style="background:#f97316;color:#fff;width:19px;">${dNum}</th>`;
            return `<th style="width:19px;">${dNum}</th>`;
        }).join('');

        const renderTableForRole = (role: MaintenanceRole, pageBreak: boolean) => {
            const acts = TREFILA_MAINTENANCE_ACTIVITIES.filter(a => a.role === role);
            const rows = acts
                .map(act => {
                    const cells = Array.from({ length: 31 }, (_, idx) => {
                        const dNum = idx + 1;
                        const info = days.find(d => d.day === dNum);
                        if (!info) return `<td style="background:#e2e8f0;"></td>`;
                        const entry = logs[makeLogKey(act.id, info.dateStr)];
                        if (!entry) {
                            return `<td style="${info.isSunday ? 'background:#fff7ed;' : ''}"></td>`;
                        }
                        if (entry.status === 'ok') return `<td class="c-ok">✓</td>`;
                        if (entry.status === 'nok') return `<td class="c-nok">✗</td>`;
                        return `<td class="c-stop">—</td>`;
                    }).join('');
                    return `
                        <tr>
                            <td class="act-col">${act.number} - ${escapeHtml(act.title)}</td>
                            <td class="per-col">${FREQUENCY_LABELS[act.frequency]}</td>
                            ${cells}
                        </tr>
                    `;
                })
                .join('');

            return `
                <div style="${pageBreak ? 'page-break-after: always; break-after: page;' : ''}">
                    <div class="hdr">
                        <div class="hdr-logo"><img src="${logoUrl}" alt="ITA AÇOS" /></div>
                        <div class="hdr-center">
                            <div class="hdr-title">TREFILADORA DHALMAR DHTRF - CRONOGRAMA DE MANUTENÇÃO</div>
                            <div class="hdr-sub">PLANO DE MANUTENÇÃO PREVENTIVA &nbsp;|&nbsp; RESPONSÁVEL: ${role}</div>
                        </div>
                        <div class="hdr-right">
                            <div style="font-weight:800;color:#002060;">MÊS: ${monthLabel}</div>
                            <div>Manual Ref.: DHTRF - V1.0.0</div>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th style="text-align:left;min-width:170px;">ATIVIDADE DE INSPEÇÃO / MANUTENÇÃO</th>
                                <th style="width:52px;">PERÍODO</th>
                                ${dayColsHeader}
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                    <div class="footer-row">
                        <div style="flex:1.5;">
                            <strong>LEGENDA:</strong> [ ✓ ] Conforme / Executado &nbsp;|&nbsp; [ ✗ ] Não Conforme (Abrir OS) &nbsp;|&nbsp; [ — ] Máquina Parada / Sem Turno
                        </div>
                        <div style="flex:1;text-align:center;border-left:1px solid #94a3b8;padding-left:8px;">
                            <strong>VISTO DO ${role}</strong><br/><br/>Assinatura: ____________________ Data: ___/___/202__
                        </div>
                        <div style="flex:1;text-align:center;border-left:1px solid #94a3b8;padding-left:8px;">
                            <strong>VISTO GESTÃO / SUPERVISÃO</strong><br/><br/>Assinatura: ____________________ Data: ___/___/202__
                        </div>
                    </div>
                </div>
            `;
        };

        const bodyContent =
            roleFilter === 'ALL'
                ? renderTableForRole('OPERADOR', true) + renderTableForRole('MECÂNICO', false)
                : renderTableForRole(roleFilter, false);

        const win = window.open('', '_blank', 'width=1200,height=800');
        if (!win) {
            alert('Permita pop-ups no navegador para abrir a folha mensal.');
            return;
        }

        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Folha Mensal de Manutenção - ${monthLabel}</title>
                <style>
                    @page { size: A4 landscape; margin: 6mm; }
                    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    body { font-family: Arial, Helvetica, sans-serif; margin: 0; color: #0f172a; font-size: 8.5px; }
                    .hdr { display: flex; border: 1.5px solid #002060; margin-bottom: 6px; }
                    .hdr-logo { width: 150px; padding: 4px 8px; display: flex; align-items: center; justify-content: center; border-right: 1.5px solid #002060; }
                    .hdr-logo img { max-width: 130px; max-height: 42px; object-fit: contain; }
                    .hdr-center { flex: 1; display: flex; flex-direction: column; }
                    .hdr-title { background: #002060; color: #fff; font-weight: 900; font-size: 12px; text-align: center; padding: 5px; }
                    .hdr-sub { background: #fff7ed; color: #9a3412; font-weight: 700; font-size: 9px; text-align: center; padding: 3px; border-top: 1px solid #002060; }
                    .hdr-right { width: 190px; border-left: 1.5px solid #002060; padding: 5px; text-align: center; display: flex; flex-direction: column; justify-content: center; background: #f8fafc; font-size: 9px; }
                    table { width: 100%; border-collapse: collapse; }
                    th, td { border: 1px solid #94a3b8; padding: 2px 3px; text-align: center; }
                    thead th { background: #002060; color: #fff; font-weight: 700; font-size: 8px; }
                    .act-col { text-align: left; font-weight: 600; font-size: 8px; }
                    .per-col { font-weight: 700; font-size: 7.5px; background: #f8fafc; }
                    .c-ok { background: #dcfce7; color: #15803d; font-weight: 900; font-size: 10px; }
                    .c-nok { background: #fee2e2; color: #b91c1c; font-weight: 900; font-size: 10px; }
                    .c-stop { background: #f1f5f9; color: #475569; font-weight: 900; font-size: 10px; }
                    .footer-row { display: flex; border: 1px solid #94a3b8; margin-top: 6px; padding: 6px 8px; font-size: 8px; align-items: center; }
                </style>
            </head>
            <body>
                ${bodyContent}
                <script>
                    window.onload = function() { setTimeout(function() { window.focus(); window.print(); }, 300); };
                </script>
            </body>
            </html>
        `);
        win.document.close();
    };

    const weekBoundsSelected = useMemo(() => getWeekBounds(selectedWeekRef), [selectedWeekRef]);
    const isRetroactiveMonth = selectedMonth < currentMonthKey;

    return (
        <div className="space-y-4 pb-8">
            {/* CABEÇALHO PRINCIPAL */}
            <div className="bg-[#002060] rounded-2xl shadow-md px-5 py-4 text-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-2xl">🛠️</span>
                        <h1 className="text-xl md:text-2xl font-black tracking-tight !text-white">
                            Manutenção Preventiva — Trefila Dhalmar DHTRF
                        </h1>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-500/20 border border-orange-400/50 text-orange-200">
                            Manual V1.0.0 • 26 Atividades
                        </span>
                    </div>
                    <p className="text-xs text-blue-200 mt-1">
                        Cronograma retroativo (Jun/2026+) e cobrança automática do operador no celular a partir de{' '}
                        <strong className="text-white">{formatDateBr(config.operatorReminderStartDate)}</strong>.
                    </p>
                </div>

                {/* Controles rápidos de Impressão */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-white/10 rounded-xl px-2.5 py-1.5 border border-white/15">
                        <span className="text-[11px] font-bold text-blue-200">Semana:</span>
                        <input
                            type="date"
                            value={selectedWeekRef}
                            onChange={e => e.target.value && setSelectedWeekRef(e.target.value)}
                            className="bg-transparent text-white text-xs font-bold outline-none cursor-pointer"
                        />
                    </div>
                    <button
                        onClick={handlePrintWeeklyReport}
                        className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-sm transition flex items-center gap-1.5"
                    >
                        <span>🖨️</span>
                        <span>Relatório Semanal</span>
                    </button>
                    <button
                        onClick={handlePrintMonthlyReport}
                        className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs border border-white/20 transition flex items-center gap-1.5"
                    >
                        <span>📄</span>
                        <span>Folha Mensal</span>
                    </button>
                </div>
            </div>

            {/* CARDS DE RESUMO */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Operador (Pendentes Hoje)</div>
                    <div className="mt-1 flex items-baseline justify-between">
                        <span
                            className={`text-2xl font-black ${
                                cobrancaData.operatorPendingCount > 0 ? 'text-amber-600' : 'text-emerald-600'
                            }`}
                        >
                            {cobrancaData.operatorPendingCount}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                            de {cobrancaData.operatorDue.length} prev.
                        </span>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Mecânico (Pendentes Período)</div>
                    <div className="mt-1 flex items-baseline justify-between">
                        <span
                            className={`text-2xl font-black ${
                                cobrancaData.mechanicPendingCount > 0 ? 'text-orange-600' : 'text-emerald-600'
                            }`}
                        >
                            {cobrancaData.mechanicPendingCount}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">
                            de {cobrancaData.mechanicDue.length} prev.
                        </span>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Execuções Conforme (Mês)</div>
                    <div className="mt-1 flex items-baseline justify-between">
                        <span className="text-2xl font-black text-blue-700">{cobrancaData.totalDoneMonth}</span>
                        <span className="text-[11px] font-semibold text-slate-400">{selectedMonth}</span>
                    </div>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Não Conformidades (Abrir OS)</div>
                    <div className="mt-1 flex items-baseline justify-between">
                        <span
                            className={`text-2xl font-black ${
                                cobrancaData.nokEntries.length > 0 ? 'text-red-600' : 'text-slate-400'
                            }`}
                        >
                            {cobrancaData.nokEntries.length}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400">no mês sel.</span>
                    </div>
                </div>
            </div>

            {/* NAVEGAÇÃO DE ABAS */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex flex-wrap gap-1.5">
                    {[
                        { id: 'cobranca', label: '🔔 Cobrança & Hoje' },
                        { id: 'cronograma', label: '📅 Cronograma Mensal (Jun/2026+)' },
                        { id: 'matriz', label: '📋 Matriz Geral (26 Itens)' },
                        { id: 'config', label: '⚙️ Configurações' },
                    ].map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                                activeTab === tab.id
                                    ? 'bg-[#002060] text-white shadow-sm'
                                    : 'text-slate-600 hover:bg-slate-100'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {/* Filtro de Responsável */}
                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500">Resp.:</span>
                    {(['ALL', 'OPERADOR', 'MECÂNICO'] as const).map(r => (
                        <button
                            key={r}
                            onClick={() => setRoleFilter(r)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                                roleFilter === r
                                    ? r === 'MECÂNICO'
                                        ? 'bg-orange-600 text-white'
                                        : 'bg-blue-700 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                        >
                            {r === 'ALL' ? 'Todos' : r}
                        </button>
                    ))}
                </div>
            </div>

            {loading ? (
                <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 text-slate-500 font-semibold">
                    Carregando plano de manutenção...
                </div>
            ) : (
                <>
                    {/* ============================================================= */}
                    {/* ABA 1: COBRANÇA & HOJE                                        */}
                    {/* ============================================================= */}
                    {activeTab === 'cobranca' && (
                        <div className="space-y-4">
                            {/* Banner informativo da cobrança automática ao operador */}
                            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="text-xs text-blue-900">
                                    <strong>📱 Cobrança Automática no Celular do Operador:</strong>{' '}
                                    {todayStr >= config.operatorReminderStartDate ? (
                                        <span className="text-emerald-700 font-bold">
                                            ATIVA — O app da Trefila cobra automaticamente o operador até ele confirmar as tarefas de hoje.
                                        </span>
                                    ) : (
                                        <span>
                                            Programada para iniciar automaticamente em{' '}
                                            <strong className="text-blue-700">
                                                {formatDateBr(config.operatorReminderStartDate)} (Segunda-feira)
                                            </strong>
                                            . Os meses retroativos ficam liberados para você preencher na aba{' '}
                                            <strong>Cronograma Mensal</strong>.
                                        </span>
                                    )}
                                </div>
                                <span className="text-[11px] font-bold text-blue-700 whitespace-nowrap">
                                    Hoje: {formatDateBr(todayStr)} ({WEEKDAY_NAMES_FULL[parseLocalDate(todayStr).getDay()]})
                                </span>
                            </div>

                            {/* Não conformidades abertas no mês */}
                            {cobrancaData.nokEntries.length > 0 && (
                                <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-2">
                                    <div className="text-xs font-black text-red-800 uppercase">
                                        ⚠️ Não Conformidades Registradas ({selectedMonth}) — Verificar / Abrir OS
                                    </div>
                                    <div className="space-y-1.5">
                                        {cobrancaData.nokEntries.map(e => {
                                            const act = TREFILA_MAINTENANCE_ACTIVITIES.find(a => a.id === e.activityId);
                                            return (
                                                <div
                                                    key={`${e.activityId}-${e.date}`}
                                                    className="bg-white rounded-lg border border-red-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                                >
                                                    <div>
                                                        <span className="font-bold text-red-700">{formatDateBr(e.date)}</span>{' '}
                                                        • <span className="font-bold text-slate-800">{act?.number} - {act?.title}</span>
                                                        {e.notes && <div className="text-slate-600 mt-0.5">Obs: {e.notes}</div>}
                                                    </div>
                                                    <span className="text-[11px] text-slate-500 font-semibold">
                                                        Por: {e.performedBy}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {/* Coluna Operador */}
                                {(roleFilter === 'ALL' || roleFilter === 'OPERADOR') && (
                                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                        <div className="bg-blue-900 text-white px-4 py-3 flex items-center justify-between">
                                            <div>
                                                <h2 className="font-black text-sm !text-white">👷 Rotina do Operador</h2>
                                                <p className="text-[11px] text-blue-200">
                                                    Turno 8h, Diário, Semanal e Mensal
                                                </p>
                                            </div>
                                            <span className="px-2.5 py-1 rounded-full text-xs font-black bg-white/15">
                                                {cobrancaData.operatorPendingCount} pendente(s)
                                            </span>
                                        </div>
                                        <div className="divide-y divide-slate-100">
                                            {cobrancaData.operatorDue.length === 0 ? (
                                                <div className="p-6 text-center text-xs text-slate-400">
                                                    Nenhuma atividade programada para hoje (Domingo / sem expediente).
                                                </div>
                                            ) : (
                                                cobrancaData.operatorDue.map(({ activity, done }) => (
                                                    <div
                                                        key={activity.id}
                                                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                                            done?.status === 'ok'
                                                                ? 'bg-emerald-50/40'
                                                                : done?.status === 'nok'
                                                                ? 'bg-red-50/50'
                                                                : ''
                                                        }`}
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-[11px] font-black text-blue-800 bg-blue-100 px-1.5 py-0.5 rounded">
                                                                    {activity.number}
                                                                </span>
                                                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                                                    {FREQUENCY_LABELS[activity.frequency]}
                                                                </span>
                                                                {done && (
                                                                    <span
                                                                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                                                            done.status === 'ok'
                                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                                : done.status === 'nok'
                                                                                ? 'bg-red-100 text-red-800'
                                                                                : 'bg-slate-200 text-slate-700'
                                                                        }`}
                                                                    >
                                                                        {done.status === 'ok'
                                                                            ? `✓ Feito (${formatDateBr(done.date)})`
                                                                            : done.status === 'nok'
                                                                            ? '✗ Não Conforme'
                                                                            : '— Parada'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-xs font-bold text-slate-800 mt-1">
                                                                {activity.title}
                                                            </div>
                                                            {done?.performedBy && (
                                                                <div className="text-[10px] text-slate-500 mt-0.5">
                                                                    Resp.: {done.performedBy}
                                                                    {done.notes ? ` • Obs: ${done.notes}` : ''}
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                disabled={saving}
                                                                onClick={() => handleQuickMark(activity, todayStr, 'ok')}
                                                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                                                                    done?.status === 'ok'
                                                                        ? 'bg-emerald-600 text-white'
                                                                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white border border-emerald-200'
                                                                }`}
                                                            >
                                                                ✓ Feito
                                                            </button>
                                                            <button
                                                                disabled={saving}
                                                                onClick={() =>
                                                                    setEditingCell({
                                                                        activity,
                                                                        dateStr: todayStr,
                                                                        status: 'nok',
                                                                        notes: done?.notes || '',
                                                                        performedBy: currentUser?.username || 'Operador',
                                                                    })
                                                                }
                                                                className="px-2 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-600 hover:text-white border border-red-200 transition"
                                                                title="Registrar Não Conformidade"
                                                            >
                                                                ✗
                                                            </button>
                                                            <button
                                                                disabled={saving}
                                                                onClick={() => handleQuickMark(activity, todayStr, 'stopped')}
                                                                className="px-2 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-600 hover:bg-slate-600 hover:text-white border border-slate-200 transition"
                                                                title="Máquina Parada / Sem Turno"
                                                            >
                                                                —
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Coluna Mecânico */}
                                {(roleFilter === 'ALL' || roleFilter === 'MECÂNICO') && (
                                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                        <div className="bg-orange-600 text-white px-4 py-3 flex items-center justify-between">
                                            <div>
                                                <h2 className="font-black text-sm !text-white">🔧 Manutenção Preventiva — Mecânico</h2>
                                                <p className="text-[11px] text-orange-100">
                                                    Semanal, Mensal, Semestral e Anual
                                                </p>
                                            </div>
                                            <span className="px-2.5 py-1 rounded-full text-xs font-black bg-white/20">
                                                {cobrancaData.mechanicPendingCount} pendente(s)
                                            </span>
                                        </div>
                                        <div className="divide-y divide-slate-100">
                                            {cobrancaData.mechanicDue.length === 0 ? (
                                                <div className="p-6 text-center text-xs text-slate-400">
                                                    Nenhuma manutenção de mecânico pendente para este período.
                                                </div>
                                            ) : (
                                                cobrancaData.mechanicDue.map(({ activity, done }) => (
                                                    <div
                                                        key={activity.id}
                                                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                                            done?.status === 'ok'
                                                                ? 'bg-emerald-50/40'
                                                                : done?.status === 'nok'
                                                                ? 'bg-red-50/50'
                                                                : ''
                                                        }`}
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-[11px] font-black text-orange-800 bg-orange-100 px-1.5 py-0.5 rounded">
                                                                    {activity.number}
                                                                </span>
                                                                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                                                    {FREQUENCY_LABELS[activity.frequency]}
                                                                </span>
                                                                {done && (
                                                                    <span
                                                                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                                                            done.status === 'ok'
                                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                                : done.status === 'nok'
                                                                                ? 'bg-red-100 text-red-800'
                                                                                : 'bg-slate-200 text-slate-700'
                                                                        }`}
                                                                    >
                                                                        {done.status === 'ok'
                                                                            ? `✓ Feito (${formatDateBr(done.date)})`
                                                                            : done.status === 'nok'
                                                                            ? '✗ Não Conforme'
                                                                            : '— Parada'}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-xs font-bold text-slate-800 mt-1">
                                                                {activity.title}
                                                            </div>
                                                            {done?.performedBy && (
                                                                <div className="text-[10px] text-slate-500 mt-0.5">
                                                                    Resp.: {done.performedBy}
                                                                    {done.notes ? ` • Obs: ${done.notes}` : ''}
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                disabled={saving}
                                                                onClick={() => handleQuickMark(activity, todayStr, 'ok')}
                                                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                                                                    done?.status === 'ok'
                                                                        ? 'bg-emerald-600 text-white'
                                                                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white border border-emerald-200'
                                                                }`}
                                                            >
                                                                ✓ Feito
                                                            </button>
                                                            <button
                                                                disabled={saving}
                                                                onClick={() =>
                                                                    setEditingCell({
                                                                        activity,
                                                                        dateStr: todayStr,
                                                                        status: 'nok',
                                                                        notes: done?.notes || '',
                                                                        performedBy: currentUser?.username || 'Mecânico',
                                                                    })
                                                                }
                                                                className="px-2 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-600 hover:text-white border border-red-200 transition"
                                                                title="Registrar Não Conformidade"
                                                            >
                                                                ✗
                                                            </button>
                                                            <button
                                                                disabled={saving}
                                                                onClick={() => handleQuickMark(activity, todayStr, 'stopped')}
                                                                className="px-2 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-600 hover:bg-slate-600 hover:text-white border border-slate-200 transition"
                                                                title="Máquina Parada"
                                                            >
                                                                —
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ============================================================= */}
                    {/* ABA 2: CRONOGRAMA MENSAL (RETROATIVO JUN/2026+)               */}
                    {/* ============================================================= */}
                    {activeTab === 'cronograma' && (
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                            {/* Barra superior do Cronograma */}
                            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <label className="text-xs font-bold text-slate-600">Mês de Referência:</label>
                                    <select
                                        value={selectedMonth}
                                        onChange={e => setSelectedMonth(e.target.value)}
                                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800 shadow-sm"
                                    >
                                        {availableMonths.map(m => (
                                            <option key={m.key} value={m.key}>
                                                {m.label} {m.key < currentMonthKey ? '(Retroativo)' : m.key === currentMonthKey ? '(Mês Atual)' : ''}
                                            </option>
                                        ))}
                                    </select>
                                    {isRetroactiveMonth && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
                                            MODO RETROATIVO — Preenchimento liberado para Gestão
                                        </span>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {isGestor && (
                                        <button
                                            onClick={() => {
                                                setRetroStartDay(1);
                                                setRetroEndDay(daysInSelectedMonth.length);
                                                setShowRetroModal(true);
                                            }}
                                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-sm transition"
                                        >
                                            ⚡ Lançamento Rápido (Retroativo / Lote)
                                        </button>
                                    )}
                                    <span className="text-[11px] text-slate-500 font-medium">
                                        Clique em qualquer dia da grade para marcar ou editar.
                                    </span>
                                </div>
                            </div>

                            {/* Tabela Grade 1..31 */}
                            <div className="overflow-x-auto">
                                <table className="w-full border-collapse text-[11px]">
                                    <thead>
                                        <tr className="bg-[#002060] text-white">
                                            <th className="sticky left-0 z-20 bg-[#002060] text-left px-3 py-2 min-w-[230px] border-r border-blue-800">
                                                ATIVIDADE DE INSPEÇÃO / MANUTENÇÃO
                                            </th>
                                            <th className="px-2 py-2 text-center border-r border-blue-800 min-w-[68px]">
                                                PERÍODO
                                            </th>
                                            <th className="px-2 py-2 text-center border-r border-blue-800 min-w-[74px]">
                                                RESP.
                                            </th>
                                            {daysInSelectedMonth.map(d => (
                                                <th
                                                    key={d.day}
                                                    className={`px-1 py-2 text-center min-w-[28px] border-r border-white/15 ${
                                                        d.isSunday
                                                            ? 'bg-orange-500 text-white'
                                                            : d.dateStr === todayStr
                                                            ? 'bg-cyan-600 text-white'
                                                            : ''
                                                    }`}
                                                    title={`${formatDateBr(d.dateStr)} (${WEEKDAY_NAMES_FULL[d.dow]})`}
                                                >
                                                    <div className="font-black leading-none">{d.day}</div>
                                                    <div className="text-[9px] font-normal opacity-80 mt-0.5">
                                                        {WEEKDAY_NAMES_SHORT[d.dow][0]}
                                                    </div>
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {filteredActivities.map(act => (
                                            <tr key={act.id} className="hover:bg-blue-50/40">
                                                <td className="sticky left-0 z-10 bg-white px-3 py-1.5 font-semibold text-slate-800 border-r border-slate-200">
                                                    <span className="font-black text-blue-900 mr-1.5">{act.number}</span>
                                                    {act.title}
                                                </td>
                                                <td className="px-2 py-1.5 text-center font-bold text-slate-600 border-r border-slate-200 bg-slate-50">
                                                    {FREQUENCY_LABELS[act.frequency]}
                                                </td>
                                                <td className="px-2 py-1.5 text-center border-r border-slate-200">
                                                    <span
                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                            act.role === 'OPERADOR'
                                                                ? 'bg-blue-100 text-blue-800'
                                                                : 'bg-orange-100 text-orange-800'
                                                        }`}
                                                    >
                                                        {act.role}
                                                    </span>
                                                </td>
                                                {daysInSelectedMonth.map(d => {
                                                    const entry = logs[makeLogKey(act.id, d.dateStr)];
                                                    return (
                                                        <td
                                                            key={d.day}
                                                            onClick={() =>
                                                                setEditingCell({
                                                                    activity: act,
                                                                    dateStr: d.dateStr,
                                                                    status: entry?.status || 'ok',
                                                                    notes: entry?.notes || '',
                                                                    performedBy:
                                                                        entry?.performedBy || currentUser?.username || 'Gestão',
                                                                })
                                                            }
                                                            className={`text-center cursor-pointer border-r border-slate-200 transition select-none ${
                                                                entry?.status === 'ok'
                                                                    ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-black text-sm'
                                                                    : entry?.status === 'nok'
                                                                    ? 'bg-red-100 hover:bg-red-200 text-red-700 font-black text-sm'
                                                                    : entry?.status === 'stopped'
                                                                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-600 font-black'
                                                                    : d.isSunday
                                                                    ? 'bg-orange-50/70 hover:bg-orange-100'
                                                                    : 'hover:bg-blue-100/70'
                                                            }`}
                                                            title={
                                                                entry
                                                                    ? `${formatDateBr(d.dateStr)} • ${
                                                                          entry.status === 'ok'
                                                                              ? 'Conforme'
                                                                              : entry.status === 'nok'
                                                                              ? 'Não Conforme'
                                                                              : 'Parada'
                                                                      } • Por: ${entry.performedBy}${
                                                                          entry.notes ? ` • Obs: ${entry.notes}` : ''
                                                                      }`
                                                                    : `${formatDateBr(d.dateStr)} • Clique para lançar`
                                                            }
                                                        >
                                                            {entry?.status === 'ok'
                                                                ? '✓'
                                                                : entry?.status === 'nok'
                                                                ? '✗'
                                                                : entry?.status === 'stopped'
                                                                ? '—'
                                                                : ''}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Legenda */}
                            <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                <div className="flex flex-wrap items-center gap-4">
                                    <span className="flex items-center gap-1">
                                        <span className="inline-block w-4 h-4 rounded bg-emerald-100 text-emerald-800 font-black text-center leading-4">
                                            ✓
                                        </span>
                                        Conforme / Executado
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="inline-block w-4 h-4 rounded bg-red-100 text-red-700 font-black text-center leading-4">
                                            ✗
                                        </span>
                                        Não Conforme (Abrir OS)
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="inline-block w-4 h-4 rounded bg-slate-200 text-slate-600 font-black text-center leading-4">
                                            —
                                        </span>
                                        Máquina Parada / Sem Turno
                                    </span>
                                    <span className="flex items-center gap-1">
                                        <span className="inline-block w-4 h-4 rounded bg-orange-500"></span>
                                        Domingo
                                    </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    Semana selecionada p/ impressão: <strong>{formatDateBr(weekBoundsSelected.start)}</strong> a{' '}
                                    <strong>{formatDateBr(weekBoundsSelected.end)}</strong>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ============================================================= */}
                    {/* ABA 3: MATRIZ GERAL (26 ATIVIDADES DHALMAR)                   */}
                    {/* ============================================================= */}
                    {activeTab === 'matriz' && (
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="p-4 border-b border-slate-200 bg-slate-50">
                                <h2 className="font-black text-sm text-[#002060]">
                                    Matriz Geral — Plano de Manutenção Trefiladora Dhalmar DHTRF (Manual V1.0.0)
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Separação oficial das 26 atividades periódicas entre rotina operacional (Operador) e manutenção preventiva técnica (Mecânico).
                                </p>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs border-collapse">
                                    <thead>
                                        <tr className="bg-[#002060] text-white">
                                            <th className="px-3 py-2.5 text-center w-10">#</th>
                                            <th className="px-3 py-2.5 text-left">Atividade de Manutenção</th>
                                            <th className="px-2 py-2.5 text-center">Turno 8h</th>
                                            <th className="px-2 py-2.5 text-center">Diário</th>
                                            <th className="px-2 py-2.5 text-center">Semanal</th>
                                            <th className="px-2 py-2.5 text-center">Mensal</th>
                                            <th className="px-2 py-2.5 text-center">Semestral</th>
                                            <th className="px-2 py-2.5 text-center">Anual</th>
                                            <th className="px-3 py-2.5 text-center">Responsável</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {filteredActivities.map(act => (
                                            <tr key={act.id} className="hover:bg-slate-50">
                                                <td className="px-3 py-2 text-center font-black text-slate-700">{act.number}</td>
                                                <td className="px-3 py-2 font-semibold text-slate-800">{act.title}</td>
                                                {(['turno_8h', 'diario', 'semanal', 'mensal', 'semestral', 'anual'] as const).map(freq => (
                                                    <td key={freq} className="px-2 py-2 text-center">
                                                        {act.frequency === freq ? (
                                                            <span
                                                                className={`inline-block w-3 h-3 rounded-full ${
                                                                    act.role === 'OPERADOR' ? 'bg-blue-800' : 'bg-orange-500'
                                                                }`}
                                                            />
                                                        ) : null}
                                                    </td>
                                                ))}
                                                <td className="px-3 py-2 text-center">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                            act.role === 'OPERADOR'
                                                                ? 'bg-blue-100 text-blue-900'
                                                                : 'bg-orange-100 text-orange-800'
                                                        }`}
                                                    >
                                                        {act.role}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <div className="p-3 bg-amber-50 border-t border-amber-200 text-xs text-amber-900">
                                <strong>AVISO TÉCNICO (MANUAL DHALMAR):</strong> Todos os redutores devem ser inspecionados conforme tabela própria de inspeção, e recomenda-se sempre consultar o manual do fabricante de cada componente para intervalos específicos e tipo de lubrificante adequado.
                            </div>
                        </div>
                    )}

                    {/* ============================================================= */}
                    {/* ABA 4: CONFIGURAÇÕES DA COBRANÇA                              */}
                    {/* ============================================================= */}
                    {activeTab === 'config' && (
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 max-w-2xl space-y-4">
                            <div>
                                <h2 className="font-black text-base text-[#002060]">⚙️ Configurações de Cobrança Automática</h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Defina a partir de qual data o sistema começa a cobrar o operador no celular/app da Trefila.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Início da cobrança para o Operador
                                    </label>
                                    <input
                                        type="date"
                                        value={config.operatorReminderStartDate}
                                        onChange={e =>
                                            setConfig(prev => ({
                                                ...prev,
                                                operatorReminderStartDate: e.target.value || '2026-12-14',
                                            }))
                                        }
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold text-slate-800"
                                    />
                                    <p className="text-[11px] text-slate-500 mt-1">
                                        Datas anteriores a esta ficam apenas para lançamento retroativo da gestão.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Dia da semana para itens Semanais
                                    </label>
                                    <select
                                        value={config.weeklyDueDay}
                                        onChange={e =>
                                            setConfig(prev => ({ ...prev, weeklyDueDay: Number(e.target.value) }))
                                        }
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold text-slate-800"
                                    >
                                        <option value={1}>Segunda-feira</option>
                                        <option value={2}>Terça-feira</option>
                                        <option value={3}>Quarta-feira</option>
                                        <option value={4}>Quinta-feira</option>
                                        <option value={5}>Sexta-feira</option>
                                    </select>
                                    <p className="text-[11px] text-slate-500 mt-1">
                                        Se não for feito no dia, continua cobrando nos dias seguintes da semana.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Dia do mês para itens Mensais
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={28}
                                        value={config.monthlyDueDay}
                                        onChange={e =>
                                            setConfig(prev => ({
                                                ...prev,
                                                monthlyDueDay: Math.max(1, Math.min(28, Number(e.target.value) || 1)),
                                            }))
                                        }
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-bold text-slate-800"
                                    />
                                </div>
                            </div>

                            <div className="pt-2">
                                <button
                                    disabled={saving}
                                    onClick={handleSaveConfig}
                                    className="px-5 py-2.5 rounded-xl bg-[#002060] hover:bg-blue-900 text-white font-bold text-xs shadow-sm transition"
                                >
                                    {saving ? 'Salvando...' : '💾 Salvar Configurações'}
                                </button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* ===================================================================== */}
            {/* MODAL: EDITAR / MARCAR CÉLULA                                         */}
            {/* ===================================================================== */}
            {editingCell && (
                <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full overflow-hidden">
                        <div className="bg-[#002060] text-white px-5 py-3.5 flex items-center justify-between">
                            <div>
                                <div className="text-[11px] text-blue-200 font-bold">
                                    {formatDateBr(editingCell.dateStr)} • {FREQUENCY_LABELS[editingCell.activity.frequency]} •{' '}
                                    {editingCell.activity.role}
                                </div>
                                <h3 className="font-black text-sm !text-white mt-0.5">
                                    {editingCell.activity.number} - {editingCell.activity.title}
                                </h3>
                            </div>
                            <button
                                onClick={() => setEditingCell(null)}
                                className="text-white/80 hover:text-white font-bold text-lg px-2"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1.5">Status da Execução</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {[
                                        { id: 'ok', label: '✓ Conforme', cls: 'bg-emerald-600 text-white border-emerald-600' },
                                        { id: 'nok', label: '✗ Não Conf.', cls: 'bg-red-600 text-white border-red-600' },
                                        { id: 'stopped', label: '— Parada', cls: 'bg-slate-600 text-white border-slate-600' },
                                    ].map(opt => (
                                        <button
                                            key={opt.id}
                                            onClick={() =>
                                                setEditingCell(prev => (prev ? { ...prev, status: opt.id as MaintenanceStatus } : null))
                                            }
                                            className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                                                editingCell.status === opt.id
                                                    ? opt.cls
                                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Executado por</label>
                                <input
                                    type="text"
                                    value={editingCell.performedBy}
                                    onChange={e =>
                                        setEditingCell(prev => (prev ? { ...prev, performedBy: e.target.value } : null))
                                    }
                                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
                                    placeholder="Nome do operador ou mecânico"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">
                                    Observação / Ocorrência {editingCell.status === 'nok' ? '(Recomendado descrever)' : '(Opcional)'}
                                </label>
                                <textarea
                                    rows={3}
                                    value={editingCell.notes}
                                    onChange={e =>
                                        setEditingCell(prev => (prev ? { ...prev, notes: e.target.value } : null))
                                    }
                                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                                    placeholder="Ex: Vazamento leve no mancal, solicitada troca de retentor..."
                                />
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                <button
                                    disabled={saving}
                                    onClick={handleClearEditingCell}
                                    className="px-3 py-2 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50 transition"
                                >
                                    🗑️ Limpar dia
                                </button>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => setEditingCell(null)}
                                        className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        disabled={saving}
                                        onClick={handleSaveEditingCell}
                                        className="px-4 py-2 rounded-lg text-xs font-bold bg-[#002060] text-white hover:bg-blue-900"
                                    >
                                        {saving ? 'Salvando...' : 'Salvar'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================================== */}
            {/* MODAL: LANÇAMENTO RÁPIDO RETROATIVO                                   */}
            {/* ===================================================================== */}
            {showRetroModal && (
                <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-xl max-w-md w-full overflow-hidden">
                        <div className="bg-amber-500 text-white px-5 py-3.5 flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold text-amber-100">Mês: {selectedMonth}</div>
                                <h3 className="font-black text-sm !text-white">⚡ Lançamento Rápido (Retroativo / Lote)</h3>
                            </div>
                            <button
                                onClick={() => setShowRetroModal(false)}
                                className="text-white/90 hover:text-white font-bold text-lg px-2"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 space-y-3.5 text-xs">
                            <p className="text-slate-600">
                                Preenche automaticamente os dias úteis (Seg a Sex) no intervalo escolhido para agilizar o lançamento dos 6 meses retroativos. Depois você pode ajustar qualquer dia individualmente na grade.
                            </p>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Do dia</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={daysInSelectedMonth.length}
                                        value={retroStartDay}
                                        onChange={e => setRetroStartDay(Number(e.target.value) || 1)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Até o dia</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={daysInSelectedMonth.length}
                                        value={retroEndDay}
                                        onChange={e => setRetroEndDay(Number(e.target.value) || daysInSelectedMonth.length)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Responsável</label>
                                    <select
                                        value={retroRole}
                                        onChange={e => setRetroRole(e.target.value as any)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold"
                                    >
                                        <option value="ALL">Todos (Operador + Mecânico)</option>
                                        <option value="OPERADOR">Somente Operador</option>
                                        <option value="MECÂNICO">Somente Mecânico</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Marcar como</label>
                                    <select
                                        value={retroStatus}
                                        onChange={e => setRetroStatus(e.target.value as MaintenanceStatus)}
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold"
                                    >
                                        <option value="ok">✓ Conforme / Executado</option>
                                        <option value="stopped">— Máquina Parada</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Registrado por</label>
                                <input
                                    type="text"
                                    value={retroPerformedBy}
                                    onChange={e => setRetroPerformedBy(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-semibold"
                                />
                            </div>

                            <label className="flex items-center gap-2 cursor-pointer pt-1">
                                <input
                                    type="checkbox"
                                    checked={retroIncludeWeeklyMonthly}
                                    onChange={e => setRetroIncludeWeeklyMonthly(e.target.checked)}
                                    className="rounded"
                                />
                                <span className="font-semibold text-slate-700">
                                    Incluir também Semanais, Mensais, Semestrais e Anuais do mês
                                </span>
                            </label>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    onClick={() => setShowRetroModal(false)}
                                    className="px-4 py-2 rounded-lg font-bold bg-slate-100 text-slate-700 hover:bg-slate-200"
                                >
                                    Cancelar
                                </button>
                                <button
                                    disabled={saving}
                                    onClick={handleApplyRetroBatch}
                                    className="px-4 py-2 rounded-lg font-bold bg-amber-500 text-white hover:bg-amber-600"
                                >
                                    {saving ? 'Aplicando...' : '⚡ Aplicar Lançamento'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MaintenanceManager;
