import React, { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'ita_pwa_install_dismissed_until';

const PwaInstallPrompt: React.FC = () => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isStandalone, setIsStandalone] = useState(true);
    const [isIos, setIsIos] = useState(false);
    const [dismissed, setDismissed] = useState(false);
    const [showIosGuide, setShowIosGuide] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const standalone =
            window.matchMedia('(display-mode: standalone)').matches ||
            (window.navigator as any).standalone === true;
        setIsStandalone(standalone);

        const ua = window.navigator.userAgent || '';
        const iosDevice = /iPhone|iPad|iPod/i.test(ua) && !(window as any).MSStream;
        setIsIos(iosDevice);

        try {
            const until = Number(localStorage.getItem(DISMISS_KEY) || '0');
            if (until > Date.now()) setDismissed(true);
        } catch {
            // ignore
        }

        const handleBeforeInstall = (e: Event) => {
            e.preventDefault();
            setDeferredPrompt(e as BeforeInstallPromptEvent);
        };

        const handleAppInstalled = () => {
            setDeferredPrompt(null);
            setIsStandalone(true);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstall);
        window.addEventListener('appinstalled', handleAppInstalled);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, []);

    const handleDismiss = () => {
        setDismissed(true);
        try {
            // Oculta por 24 horas se o usuário fechar
            localStorage.setItem(DISMISS_KEY, String(Date.now() + 24 * 60 * 60 * 1000));
        } catch {
            // ignore
        }
    };

    const handleInstallClick = async () => {
        if (deferredPrompt) {
            await deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            if (choice.outcome === 'accepted') {
                setDeferredPrompt(null);
                setIsStandalone(true);
            }
            return;
        }
        if (isIos) {
            setShowIosGuide(true);
        }
    };

    if (isStandalone || dismissed) return null;
    if (!deferredPrompt && !isIos) return null;

    return (
        <>
            <div className="no-print fixed bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-4 sm:max-w-sm z-[140] bg-[#0F3F5C] text-white rounded-2xl shadow-2xl border border-sky-400/30 p-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                    <img
                        src="/icon-192.png"
                        alt="Gestão Inteligente"
                        className="w-10 h-10 rounded-xl bg-white p-1 shrink-0 object-contain shadow-xs"
                    />
                    <div className="min-w-0">
                        <div className="text-xs font-black leading-tight truncate">
                            📲 Instalar App GESTÃO INTELIGENTE
                        </div>
                        <div className="text-[10px] text-sky-200 font-semibold truncate">
                            Tela cheia direto da tela inicial
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        onClick={handleInstallClick}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wide shadow-xs active:scale-95 transition cursor-pointer"
                    >
                        Instalar
                    </button>
                    <button
                        type="button"
                        onClick={handleDismiss}
                        className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-black flex items-center justify-center cursor-pointer"
                        title="Fechar"
                    >
                        ✕
                    </button>
                </div>
            </div>

            {showIosGuide && (
                <div
                    className="fixed inset-0 z-[180] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setShowIosGuide(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-black text-slate-900">📲 Instalar no iPhone</h3>
                            <button
                                type="button"
                                onClick={() => setShowIosGuide(false)}
                                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 font-black flex items-center justify-center"
                            >
                                ✕
                            </button>
                        </div>
                        <ol className="space-y-2.5 text-sm text-slate-700 font-semibold">
                            <li className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                1. Toque no ícone de <strong>Compartilhar (⬆️)</strong> na barra inferior do Safari.
                            </li>
                            <li className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                2. Role e toque em <strong>"Adicionar à Tela de Início"</strong>.
                            </li>
                            <li className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                                3. Toque em <strong>Adicionar</strong> — pronto! O app aparece com ícone próprio e abre em tela cheia.
                            </li>
                        </ol>
                        <button
                            type="button"
                            onClick={() => setShowIosGuide(false)}
                            className="w-full py-3 rounded-xl bg-[#0F3F5C] text-white font-black text-sm uppercase"
                        >
                            Entendi!
                        </button>
                    </div>
                </div>
            )}
        </>
    );
};

export default PwaInstallPrompt;
