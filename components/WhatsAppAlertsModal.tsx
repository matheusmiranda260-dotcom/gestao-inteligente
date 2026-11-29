import React, { useState, useEffect } from 'react';
import {
    WhatsAppAlertConfig,
    fetchWhatsAppAlertConfig,
    saveWhatsAppAlertConfig,
    sendTestWhatsAppAlert
} from '../services/whatsappAlertService';

interface WhatsAppAlertsModalProps {
    isOpen: boolean;
    onClose: () => void;
    showNotification?: (msg: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export const WhatsAppAlertsModal: React.FC<WhatsAppAlertsModalProps> = ({
    isOpen,
    onClose,
    showNotification
}) => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testFeedback, setTestFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [config, setConfig] = useState<WhatsAppAlertConfig>({
        enabled: false,
        phone: '',
        apikey: '',
        notifyStop: true,
        notifyResume: true,
        notifyRollChange: true,
    });

    useEffect(() => {
        if (!isOpen) return;
        setLoading(true);
        setTestFeedback(null);
        fetchWhatsAppAlertConfig(true)
            .then((cfg) => setConfig(cfg))
            .finally(() => setLoading(false));
    }, [isOpen]);

    if (!isOpen) return null;

    const handleSave = async () => {
        setSaving(true);
        const ok = await saveWhatsAppAlertConfig(config);
        setSaving(false);
        if (ok) {
            showNotification?.('Configurações de alertas WhatsApp salvas!', 'success');
            onClose();
        } else {
            showNotification?.('Erro ao salvar configurações do WhatsApp.', 'error');
        }
    };

    const handleTest = async () => {
        setTesting(true);
        setTestFeedback(null);
        const res = await sendTestWhatsAppAlert(config.phone, config.apikey);
        setTesting(false);
        if (res.ok) {
            setTestFeedback({ type: 'success', text: 'Mensagem de teste enviada! Confira seu WhatsApp.' });
        } else {
            setTestFeedback({ type: 'error', text: res.error || 'Falha ao enviar teste.' });
        }
    };

    return (
        <div
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                className="bg-[#0B1A24] border border-emerald-500/30 rounded-2xl shadow-2xl w-full max-w-lg text-white overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-emerald-900/80 to-slate-900 px-5 py-4 border-b border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-xl">
                            📲
                        </div>
                        <div>
                            <h3 className="font-black text-base text-white">Alertas no WhatsApp (Grátis)</h3>
                            <p className="text-[11px] text-emerald-300/90">
                                Avisa em segundo plano sem pesar o sistema (via CallMeBot)
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white font-bold flex items-center justify-center cursor-pointer"
                    >
                        ✕
                    </button>
                </div>

                {loading ? (
                    <div className="p-8 text-center text-slate-400 text-sm">Carregando configuração...</div>
                ) : (
                    <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                        {/* Passo a passo rápido */}
                        <div className="bg-emerald-950/50 border border-emerald-500/30 rounded-xl p-3.5 text-xs text-emerald-100 space-y-1.5">
                            <div className="font-black text-emerald-300 uppercase text-[10px] tracking-wider">
                                Como ativar grátis em 30 segundos (só 1 vez):
                            </div>
                            <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-200 leading-relaxed">
                                <li>
                                    Salve o contato <strong className="text-white font-mono">+34 644 71 81 99</strong> no seu celular (nome: <em>CallMeBot</em>).
                                </li>
                                <li>
                                    Mande esta mensagem no WhatsApp para ele:{' '}
                                    <code className="bg-black/40 px-1.5 py-0.5 rounded text-emerald-300 select-all">
                                        I allow callmebot to send me messages
                                    </code>
                                </li>
                                <li>
                                    Ele vai responder na hora com sua <strong>apikey</strong> (ex: <code className="text-amber-300">123456</code>). Cole abaixo e salve!
                                </li>
                            </ol>
                        </div>

                        {/* Toggle Ativar */}
                        <label className="flex items-center justify-between bg-slate-900/80 border border-white/10 rounded-xl px-4 py-3 cursor-pointer">
                            <div>
                                <div className="font-bold text-sm text-white">Ativar alertas no WhatsApp</div>
                                <div className="text-[11px] text-slate-400">
                                    Envia notificações automáticas ao parar ou retomar máquinas
                                </div>
                            </div>
                            <input
                                type="checkbox"
                                checked={config.enabled}
                                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                                className="w-5 h-5 accent-emerald-500 cursor-pointer"
                            />
                        </label>

                        {/* Telefone e API Key */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                    Seu WhatsApp (com 55 + DDD)
                                </label>
                                <input
                                    type="text"
                                    value={config.phone}
                                    onChange={(e) => setConfig({ ...config, phone: e.target.value })}
                                    placeholder="5515999999999"
                                    className="w-full bg-black/40 border border-white/15 focus:border-emerald-400 rounded-xl px-3 py-2.5 text-sm font-mono text-white outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                    API Key do CallMeBot
                                </label>
                                <input
                                    type="text"
                                    value={config.apikey}
                                    onChange={(e) => setConfig({ ...config, apikey: e.target.value })}
                                    placeholder="Ex: 123456"
                                    className="w-full bg-black/40 border border-white/15 focus:border-emerald-400 rounded-xl px-3 py-2.5 text-sm font-mono text-white outline-none"
                                />
                            </div>
                        </div>

                        {/* Filtros de eventos */}
                        <div className="bg-slate-900/60 border border-white/10 rounded-xl p-3.5 space-y-2">
                            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                                Quais avisos receber:
                            </div>
                            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={config.notifyStop}
                                    onChange={(e) => setConfig({ ...config, notifyStop: e.target.checked })}
                                    className="w-4 h-4 accent-emerald-500"
                                />
                                <span>🔴 Avisar quando a máquina <strong>PARAR</strong> (com motivo)</span>
                            </label>
                            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={config.notifyResume}
                                    onChange={(e) => setConfig({ ...config, notifyResume: e.target.checked })}
                                    className="w-4 h-4 accent-emerald-500"
                                />
                                <span>🟢 Avisar quando a máquina ficar <strong>ATIVA</strong> (com duração da parada)</span>
                            </label>
                            <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={config.notifyRollChange}
                                    onChange={(e) => setConfig({ ...config, notifyRollChange: e.target.checked })}
                                    className="w-4 h-4 accent-emerald-500"
                                />
                                <span>🔄 Incluir paradas de <strong>Troca de Rolo</strong></span>
                            </label>
                        </div>

                        {/* Exemplo visual */}
                        <div className="bg-black/30 border border-white/10 rounded-xl p-3 text-[11px] font-mono text-slate-300 space-y-1.5">
                            <div className="text-[10px] text-slate-400 font-sans font-bold uppercase">Exemplo das mensagens:</div>
                            <div>🔴 <strong>Máquina Trefila 1 PARADA</strong> — Motivo: Troca de Rolo</div>
                            <div>🟢 <strong>Máquina Trefila 1 ATIVA</strong> — Tempo de parada: 5 min</div>
                        </div>

                        {/* Feedback do teste */}
                        {testFeedback && (
                            <div
                                className={`p-3 rounded-xl text-xs font-bold border ${
                                    testFeedback.type === 'success'
                                        ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                                        : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
                                }`}
                            >
                                {testFeedback.text}
                            </div>
                        )}

                        {/* Botões */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                            <button
                                type="button"
                                onClick={handleTest}
                                disabled={testing || !config.phone || !config.apikey}
                                className="px-3.5 py-2.5 rounded-xl bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white font-bold text-xs transition cursor-pointer"
                            >
                                {testing ? 'Enviando...' : '📨 Testar Mensagem'}
                            </button>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 font-bold text-xs cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-xs shadow-lg shadow-emerald-900/40 cursor-pointer"
                                >
                                    {saving ? 'Salvando...' : '✓ Salvar'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
