import React, { useEffect, useMemo, useState } from 'react';
import type { Employee, User } from '../types';
import {
    MotivationSystemConfig,
    MotivationPillar,
    DirectEmployeeNotice,
    CustomMotivationMessage,
    DEFAULT_MOTIVATION_CONFIG,
    PILLAR_STYLES,
    loadMotivationConfig,
    saveMotivationConfig,
} from '../services/motivationConfigService';

interface MotivationMessagesConfigProps {
    employees: Employee[];
    currentUser: User | null;
}

const formatDateTimeBR = (iso?: string): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${String(
        d.getHours()
    ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const MotivationMessagesConfig: React.FC<MotivationMessagesConfigProps> = ({
    employees,
    currentUser,
}) => {
    const [config, setConfig] = useState<MotivationSystemConfig>(DEFAULT_MOTIVATION_CONFIG);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [savedToast, setSavedToast] = useState('');

    // Form de Novo Aviso Direto
    const [noticeTargetId, setNoticeTargetId] = useState<string>('ALL');
    const [noticeEmoji, setNoticeEmoji] = useState('⭐');
    const [noticeTitle, setNoticeTitle] = useState('');
    const [noticeBody, setNoticeBody] = useState('');
    const [noticeCta, setNoticeCta] = useState('👀 Visualizar Agora');
    const [noticeActionPage, setNoticeActionPage] = useState<'peopleManagement' | 'none'>('peopleManagement');
    const [noticeShowMode, setNoticeShowMode] = useState<'once' | 'always'>('once');

    // Form de Nova Frase Rotativa
    const [showNewMsgForm, setShowNewMsgForm] = useState(false);
    const [newMsgPillar, setNewMsgPillar] = useState<MotivationPillar>('organizacao');
    const [newMsgEmoji, setNewMsgEmoji] = useState('💡');
    const [newMsgTitle, setNewMsgTitle] = useState('');
    const [newMsgBody, setNewMsgBody] = useState('');
    const [newMsgCta, setNewMsgCta] = useState('✅ Entendido, OK!');

    useEffect(() => {
        const init = async () => {
            setLoading(true);
            const loaded = await loadMotivationConfig();
            setConfig(loaded);
            setLoading(false);
        };
        init();
    }, []);

    const activeEmployees = useMemo(
        () => employees.filter(e => e.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
        [employees]
    );

    const flashSaved = (msg = 'Configuração salva com sucesso!') => {
        setSavedToast(msg);
        setTimeout(() => setSavedToast(''), 3500);
    };

    const persistConfig = async (next: MotivationSystemConfig, msg?: string) => {
        setSaving(true);
        try {
            const saved = await saveMotivationConfig(next);
            setConfig(saved);
            flashSaved(msg);
        } finally {
            setSaving(false);
        }
    };

    const applyNoticeTemplate = (type: 'cha' | 'epi' | 'geral') => {
        if (type === 'cha') {
            setNoticeEmoji('⭐');
            setNoticeTitle('Nova Avaliação Mensal disponível!');
            setNoticeBody('Sua avaliação CHA do mês foi lançada. Clique abaixo para visualizar suas notas e o que melhorar!');
            setNoticeCta('⭐ Visualizar Avaliação');
            setNoticeActionPage('peopleManagement');
            setNoticeShowMode('once');
        } else if (type === 'epi') {
            setNoticeEmoji('🦺');
            setNoticeTitle('Atenção: Segurança e EPIs');
            setNoticeBody('Reforçando: uso obrigatório de óculos, protetor auricular, bota e luvas durante todo o turno.');
            setNoticeCta('✅ Ciente, Segurança 100%!');
            setNoticeActionPage('none');
            setNoticeShowMode('once');
        } else {
            setNoticeEmoji('📢');
            setNoticeTitle('Comunicado do Gestor');
            setNoticeBody('');
            setNoticeCta('👍 OK, Entendido!');
            setNoticeActionPage('none');
            setNoticeShowMode('once');
        }
    };

    const handleAddNotice = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!noticeTitle.trim() || !noticeBody.trim()) return;
        const targetEmp = activeEmployees.find(emp => emp.id === noticeTargetId);
        const newNotice: DirectEmployeeNotice = {
            id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: noticeTitle.trim(),
            body: noticeBody.trim(),
            emoji: noticeEmoji.trim() || '📢',
            cta: noticeCta.trim() || '✅ OK, Entendido!',
            targetEmployeeId: noticeTargetId,
            targetEmployeeName: noticeTargetId === 'ALL' ? 'Todos os Colaboradores' : targetEmp?.name || 'Colaborador',
            actionPage: noticeActionPage,
            showMode: noticeShowMode,
            active: true,
            createdAt: new Date().toISOString(),
            createdBy: currentUser?.username || 'Gestor',
            readBy: [],
        };

        await persistConfig(
            { ...config, directNotices: [newNotice, ...config.directNotices] },
            '📢 Aviso publicado para os colaboradores!'
        );
        setNoticeTitle('');
        setNoticeBody('');
    };

    const handleToggleNotice = async (id: string) => {
        const nextNotices = config.directNotices.map(n =>
            n.id === id ? { ...n, active: !n.active } : n
        );
        await persistConfig({ ...config, directNotices: nextNotices }, 'Status do aviso atualizado!');
    };

    const handleDeleteNotice = async (id: string) => {
        if (!confirm('Excluir este aviso?')) return;
        const nextNotices = config.directNotices.filter(n => n.id !== id);
        await persistConfig({ ...config, directNotices: nextNotices }, 'Aviso excluído!');
    };

    const handleAddCustomMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newMsgTitle.trim() || !newMsgBody.trim()) return;
        const style = PILLAR_STYLES[newMsgPillar];
        const item: CustomMotivationMessage = {
            id: `custom-${Date.now()}`,
            pillar: newMsgPillar,
            badge: style.label,
            emoji: newMsgEmoji.trim() || style.defaultEmoji,
            title: newMsgTitle.trim(),
            body: newMsgBody.trim(),
            cta: newMsgCta.trim() || '✅ OK, Combinado!',
            celebrationText: `${newMsgEmoji.trim() || '🔥'} PRA CIMA!`,
            active: true,
        };
        await persistConfig(
            { ...config, messages: [item, ...config.messages] },
            '💡 Nova frase adicionada!'
        );
        setNewMsgTitle('');
        setNewMsgBody('');
        setShowNewMsgForm(false);
    };

    const handleToggleMessage = async (id: string) => {
        const nextMessages = config.messages.map(m =>
            m.id === id ? { ...m, active: !m.active } : m
        );
        await persistConfig({ ...config, messages: nextMessages }, 'Lista de frases atualizada!');
    };

    const handleDeleteMessage = async (id: string) => {
        if (!confirm('Remover esta frase da rotação?')) return;
        const nextMessages = config.messages.filter(m => m.id !== id);
        await persistConfig({ ...config, messages: nextMessages }, 'Frase removida!');
    };

    if (loading) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 font-bold text-sm">
                Carregando configurações de mensagens...
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {savedToast && (
                <div className="p-3 rounded-xl bg-emerald-600 text-white text-xs font-black shadow-md">
                    ✅ {savedToast}
                </div>
            )}

            {/* 1. REGRAS DE EXIBIÇÃO (TEMPO E FREQUÊNCIA) */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-5 py-4 bg-gradient-to-r from-[#0F3F5C] to-[#1a5f8a] text-white">
                    <div className="text-[10px] font-black uppercase tracking-widest text-sky-200">
                        Autonomia Total do Gestor
                    </div>
                    <h2 className="text-lg sm:text-xl font-black !text-white">
                        💬 Configurar Mensagens & Avisos no Celular
                    </h2>
                    <p className="text-xs text-sky-100 mt-0.5">
                        Defina quando as frases aparecem, o intervalo de tempo e envie avisos diretos quando quiser.
                    </p>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* Ligar / Desligar */}
                        <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                            <div>
                                <div className="text-xs font-black text-slate-900">Frases Automáticas</div>
                                <div className="text-[11px] text-slate-500">
                                    {config.enabled ? 'Ativadas para operadores' : 'Desativadas (só avisos diretos)'}
                                </div>
                            </div>
                            <input
                                type="checkbox"
                                checked={config.enabled}
                                onChange={e => setConfig(prev => ({ ...prev, enabled: e.target.checked }))}
                                className="w-5 h-5 accent-[#0F3F5C] cursor-pointer"
                            />
                        </label>

                        {/* Aparecer a cada acesso */}
                        <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                            <div>
                                <div className="text-xs font-black text-slate-900">Toda vez que acessar</div>
                                <div className="text-[11px] text-slate-500">
                                    {config.showOnEveryAccess
                                        ? 'Mostra sempre que abrir o app'
                                        : 'Só mostra após passar o tempo abaixo'}
                                </div>
                            </div>
                            <input
                                type="checkbox"
                                checked={config.showOnEveryAccess}
                                onChange={e =>
                                    setConfig(prev => ({
                                        ...prev,
                                        showOnEveryAccess: e.target.checked,
                                        oncePerDay: e.target.checked ? false : prev.oncePerDay,
                                    }))
                                }
                                className="w-5 h-5 accent-[#0F3F5C] cursor-pointer"
                            />
                        </label>

                        {/* 1x por dia */}
                        <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                            <div>
                                <div className="text-xs font-black text-slate-900">Máximo 1x por dia</div>
                                <div className="text-[11px] text-slate-500">
                                    Mostra apenas na 1ª vez que entrar no dia
                                </div>
                            </div>
                            <input
                                type="checkbox"
                                checked={config.oncePerDay}
                                onChange={e =>
                                    setConfig(prev => ({
                                        ...prev,
                                        oncePerDay: e.target.checked,
                                        showOnEveryAccess: e.target.checked ? false : prev.showOnEveryAccess,
                                    }))
                                }
                                className="w-5 h-5 accent-[#0F3F5C] cursor-pointer"
                            />
                        </label>
                    </div>

                    {/* Intervalo de tempo em minutos */}
                    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <div className="text-xs font-black text-slate-900">
                                    ⏱️ Intervalo de Tempo (em minutos)
                                </div>
                                <div className="text-[11px] text-slate-500">
                                    Tempo para repetir a mensagem com a tela aberta (e intervalo mínimo se "Toda vez que acessar" estiver desligado). Use 0 para não repetir sozinho.
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                <input
                                    type="number"
                                    min={0}
                                    max={1440}
                                    value={config.intervalMinutes}
                                    onChange={e =>
                                        setConfig(prev => ({
                                            ...prev,
                                            intervalMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                        }))
                                    }
                                    className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-black text-sm text-center outline-none focus:border-[#0F3F5C]"
                                />
                                <span className="text-xs font-bold text-slate-500">min</span>
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                            {[
                                { label: 'Não repetir (0)', val: 0 },
                                { label: '15 min', val: 15 },
                                { label: '30 min', val: 30 },
                                { label: '1 hora', val: 60 },
                                { label: '2 horas', val: 120 },
                                { label: '4 horas', val: 240 },
                            ].map(preset => (
                                <button
                                    key={preset.val}
                                    type="button"
                                    onClick={() => setConfig(prev => ({ ...prev, intervalMinutes: preset.val }))}
                                    className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer border ${
                                        config.intervalMinutes === preset.val
                                            ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => persistConfig(config, 'Regras de exibição salvas!')}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wide shadow-sm cursor-pointer disabled:opacity-50"
                    >
                        {saving ? 'Salvando...' : '💾 Salvar Regras de Tempo'}
                    </button>
                </div>
            </div>

            {/* 2. AVISOS / COMUNICADOS DIRETOS (EX: NOVA AVALIAÇÃO FEITA) */}
            <div className="bg-white rounded-2xl border border-amber-300 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-black uppercase text-amber-950">
                            📢 Enviar Aviso Direto (Aparece na Tela do Colaborador)
                        </h3>
                        <p className="text-[11px] text-amber-800 font-semibold">
                            Use para avisar sobre <strong>nova avaliação feita</strong>, reuniões, metas ou recados para 1 pessoa ou toda a equipe!
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        <button
                            type="button"
                            onClick={() => applyNoticeTemplate('cha')}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black cursor-pointer"
                        >
                            ⭐ Modelo: Nova Avaliação
                        </button>
                        <button
                            type="button"
                            onClick={() => applyNoticeTemplate('epi')}
                            className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-black cursor-pointer"
                        >
                            🦺 Segurança
                        </button>
                        <button
                            type="button"
                            onClick={() => applyNoticeTemplate('geral')}
                            className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-black cursor-pointer"
                        >
                            📢 Geral
                        </button>
                    </div>
                </div>

                <form onSubmit={handleAddNotice} className="p-4 sm:p-5 space-y-3 border-b border-slate-100">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                Para quem?
                            </label>
                            <select
                                value={noticeTargetId}
                                onChange={e => setNoticeTargetId(e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                            >
                                <option value="ALL">👥 Todos os Colaboradores</option>
                                {activeEmployees.map(emp => (
                                    <option key={emp.id} value={emp.id}>
                                        👤 {emp.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                Ao clicar no botão
                            </label>
                            <select
                                value={noticeActionPage}
                                onChange={e => setNoticeActionPage(e.target.value as 'peopleManagement' | 'none')}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                            >
                                <option value="peopleManagement">⭐ Abrir Gestão de Pessoas / Avaliações</option>
                                <option value="none">✅ Apenas confirmar (OK)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                Exibição do Aviso
                            </label>
                            <select
                                value={noticeShowMode}
                                onChange={e => setNoticeShowMode(e.target.value as 'once' | 'always')}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                            >
                                <option value="once">1x até ele ler/confirmar</option>
                                <option value="always">Sempre que entrar (até eu pausar)</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Emoji</label>
                            <input
                                type="text"
                                value={noticeEmoji}
                                onChange={e => setNoticeEmoji(e.target.value)}
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl text-center font-bold outline-none"
                            />
                        </div>
                        <div className="sm:col-span-2">
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                Título do Aviso *
                            </label>
                            <input
                                type="text"
                                required
                                value={noticeTitle}
                                onChange={e => setNoticeTitle(e.target.value)}
                                placeholder="Ex: Tem uma nova avaliação feita!"
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                Texto do Botão
                            </label>
                            <input
                                type="text"
                                value={noticeCta}
                                onChange={e => setNoticeCta(e.target.value)}
                                placeholder="Visualizar"
                                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                            Mensagem *
                        </label>
                        <textarea
                            required
                            rows={2}
                            value={noticeBody}
                            onChange={e => setNoticeBody(e.target.value)}
                            placeholder="Ex: Sua avaliação mensal CHA já está disponível. Clique abaixo para conferir suas notas e o plano de melhoria!"
                            className="w-full p-3 text-sm border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={saving}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0F3F5C] hover:bg-[#0A2A3D] text-white font-black text-xs uppercase tracking-wide shadow-sm cursor-pointer disabled:opacity-50"
                    >
                        🚀 Publicar Aviso Agora
                    </button>
                </form>

                {/* Lista de Avisos Publicados */}
                <div className="divide-y divide-slate-100">
                    {config.directNotices.length === 0 ? (
                        <div className="p-5 text-center text-xs text-slate-400 font-semibold">
                            Nenhum aviso direto publicado ainda. Use o botão "⭐ Modelo: Nova Avaliação" acima para testar!
                        </div>
                    ) : (
                        config.directNotices.map(notice => (
                            <div key={notice.id} className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-base">{notice.emoji}</span>
                                        <span className="font-black text-sm text-slate-900">{notice.title}</span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                                notice.active
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : 'bg-slate-200 text-slate-600'
                                            }`}
                                        >
                                            {notice.active ? 'Ativo' : 'Pausado'}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[#0F3F5C] text-[10px] font-black">
                                            {notice.targetEmployeeName}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600">{notice.body}</p>
                                    <div className="text-[10px] text-slate-400 font-semibold flex flex-wrap gap-2">
                                        <span>Criado em {formatDateTimeBR(notice.createdAt)}</span>
                                        <span>•</span>
                                        <span className="text-emerald-700 font-black">
                                            👁️ Lido por {notice.readBy.length}
                                            {notice.readBy.length > 0
                                                ? `: ${notice.readBy.map(r => r.username).join(', ')}`
                                                : ''}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleToggleNotice(notice.id)}
                                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                    >
                                        {notice.active ? 'Pausar' : 'Reativar'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDeleteNotice(notice.id)}
                                        className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-black cursor-pointer"
                                    >
                                        Excluir
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* 3. FRASES ROTATIVAS DE MOTIVAÇÃO */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                    <div>
                        <h3 className="text-sm font-black uppercase text-slate-800">
                            💡 Frases Rotativas ({config.messages.filter(m => m.active !== false).length} ativas)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                            Ative, pause, exclua ou crie suas próprias frases de organização, segurança, metas e crescimento.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowNewMsgForm(v => !v)}
                        className="px-3.5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#0A2A3D] text-white text-xs font-black uppercase cursor-pointer"
                    >
                        {showNewMsgForm ? 'Fechar' : '+ Nova Frase'}
                    </button>
                </div>

                {showNewMsgForm && (
                    <form onSubmit={handleAddCustomMessage} className="p-4 sm:p-5 bg-sky-50/50 border-b border-slate-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Pilar / Cor</label>
                                <select
                                    value={newMsgPillar}
                                    onChange={e => setNewMsgPillar(e.target.value as MotivationPillar)}
                                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl font-bold outline-none"
                                >
                                    <option value="seguranca">🛡️ Segurança</option>
                                    <option value="organizacao">🧹 Organização (5S)</option>
                                    <option value="metas">🎯 Metas & Foco</option>
                                    <option value="crescimento">🚀 Crescimento & Atitude</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Emoji</label>
                                <input
                                    type="text"
                                    value={newMsgEmoji}
                                    onChange={e => setNewMsgEmoji(e.target.value)}
                                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl text-center font-bold outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Botão OK</label>
                                <input
                                    type="text"
                                    value={newMsgCta}
                                    onChange={e => setNewMsgCta(e.target.value)}
                                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl font-bold outline-none"
                                />
                            </div>
                        </div>
                        <input
                            type="text"
                            required
                            value={newMsgTitle}
                            onChange={e => setNewMsgTitle(e.target.value)}
                            placeholder="Título da pergunta / frase (Ex: Como tá a limpeza da máquina hoje?)"
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl font-bold outline-none"
                        />
                        <textarea
                            required
                            rows={2}
                            value={newMsgBody}
                            onChange={e => setNewMsgBody(e.target.value)}
                            placeholder="Texto completo da mensagem..."
                            className="w-full p-3 text-sm bg-white border border-slate-300 rounded-xl outline-none"
                        />
                        <button
                            type="submit"
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase cursor-pointer"
                        >
                            ✅ Adicionar Frase
                        </button>
                    </form>
                )}

                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                    {config.messages.map(msg => {
                        const isActive = msg.active !== false;
                        return (
                            <div
                                key={msg.id}
                                className={`p-3 sm:px-5 flex items-center justify-between gap-3 ${
                                    isActive ? '' : 'opacity-50 bg-slate-50'
                                }`}
                            >
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span>{msg.emoji}</span>
                                        <span className="font-black text-xs sm:text-sm text-slate-800">{msg.title}</span>
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                                            {msg.badge}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 truncate max-w-2xl mt-0.5">{msg.body}</p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleToggleMessage(msg.id)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                                            isActive
                                                ? 'bg-emerald-100 text-emerald-800'
                                                : 'bg-slate-200 text-slate-600'
                                        }`}
                                    >
                                        {isActive ? 'Ativa' : 'Pausada'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDeleteMessage(msg.id)}
                                        className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-black cursor-pointer"
                                    >
                                        ✕
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default MotivationMessagesConfig;
