import React, { useState, useEffect } from 'react';
import type { User } from '../types';

interface ShiftMotivationPromptProps {
    currentUser: User | null;
}

type Pillar = 'seguranca' | 'organizacao' | 'metas' | 'crescimento';

interface MotivationMessage {
    id: string;
    pillar: Pillar;
    badge: string;
    emoji: string;
    title: string;
    body: string;
    cta: string;
    gradient: string;
    badgeCls: string;
    buttonCls: string;
}

const MESSAGES: MotivationMessage[] = [
    // SEGURANÇA
    {
        id: 'seg-1',
        pillar: 'seguranca',
        badge: 'Segurança em 1º Lugar',
        emoji: '🛡️',
        title: 'E como tá sua segurança hoje?',
        body: 'Está usando todos os EPIs certinho? Óculos, protetor, bota e luva não são detalhe — sua família te espera inteiro em casa!',
        cta: '✅ Tô de EPI e Seguro!',
        gradient: 'from-emerald-900 via-teal-900 to-slate-900',
        badgeCls: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/40',
        buttonCls: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    },
    {
        id: 'seg-2',
        pillar: 'seguranca',
        badge: 'Atenção & Segurança',
        emoji: '⚠️',
        title: 'Pressa nunca compensa um acidente!',
        body: 'Antes de mexer na máquina, confira proteções e travas. Trabalho bem feito começa com segurança 100%.',
        cta: '👍 Combinado, Segurança 100%!',
        gradient: 'from-emerald-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/40',
        buttonCls: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    },
    {
        id: 'seg-3',
        pillar: 'seguranca',
        badge: 'Cuidado Diário',
        emoji: '🦺',
        title: 'Tudo certo com seus EPIs agora?',
        body: 'Dê uma olhada rápida ao seu redor: piso limpo, proteção fechada e EPI no lugar. Disciplina salva vidas!',
        cta: '✅ Tudo Certo Aqui!',
        gradient: 'from-teal-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-teal-400/20 text-teal-300 border-teal-400/40',
        buttonCls: 'bg-teal-400 hover:bg-teal-300 text-slate-950',
    },

    // ORGANIZAÇÃO (5S)
    {
        id: 'org-1',
        pillar: 'organizacao',
        badge: 'Organização & 5S',
        emoji: '🧹',
        title: 'E aí, como tá a organização hoje?',
        body: 'O Matheus preza muito por isso! Posto limpo, ferramentas no lugar e rolos organizados mostram o nível do profissional.',
        cta: '👍 Posto Organizado!',
        gradient: 'from-sky-900 via-[#0F3F5C] to-slate-950',
        badgeCls: 'bg-sky-400/20 text-sky-300 border-sky-400/40',
        buttonCls: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
    },
    {
        id: 'org-2',
        pillar: 'organizacao',
        badge: 'Padrão Ita Aços',
        emoji: '✨',
        title: 'Seu setor é o seu cartão de visitas!',
        body: 'Se um auditor da ISO 9001 passar na sua máquina agora, ela passa de primeira? Mantenha tudo no padrão!',
        cta: '✅ No Padrão ISO!',
        gradient: 'from-blue-900 via-[#0F3F5C] to-slate-950',
        badgeCls: 'bg-blue-400/20 text-blue-200 border-blue-400/40',
        buttonCls: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
    },
    {
        id: 'org-3',
        pillar: 'organizacao',
        badge: 'Disciplina no Posto',
        emoji: '📦',
        title: 'Entregue o posto melhor do que recebeu!',
        body: 'Sucata no lugar certo, chão limpo e apontamento em dia. Quem cuida do próprio posto se destaca na equipe.',
        cta: '👍 Pode Deixar Comigo!',
        gradient: 'from-cyan-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-cyan-400/20 text-cyan-200 border-cyan-400/40',
        buttonCls: 'bg-cyan-400 hover:bg-cyan-300 text-slate-950',
    },

    // METAS & FOCO
    {
        id: 'meta-1',
        pillar: 'metas',
        badge: 'Foco na Meta',
        emoji: '🎯',
        title: 'E aí, vai bater a meta hoje?',
        body: 'Cada minuto sem parada desnecessária aproxima você do resultado. Bora acelerar com qualidade e fazer acontecer!',
        cta: '🔥 Bora Bater a Meta!',
        gradient: 'from-amber-900 via-orange-950 to-slate-950',
        badgeCls: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    },
    {
        id: 'meta-2',
        pillar: 'metas',
        badge: 'Ritmo de Produção',
        emoji: '⚡',
        title: 'Como tá o ritmo da máquina?',
        body: 'Troca de rolo ágil, pesagem na hora e zero desperdício. É assim que a gente constrói um turno campeão!',
        cta: '✅ Ritmo Forte!',
        gradient: 'from-orange-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    },
    {
        id: 'meta-3',
        pillar: 'metas',
        badge: 'Compromisso',
        emoji: '🏆',
        title: 'Reta forte do turno — foco total!',
        body: 'Confira se todos os lotes estão pesados e apontados certinho. Resultado se conquista nos detalhes!',
        cta: '👍 Tô Focado!',
        gradient: 'from-amber-950 via-slate-900 to-slate-950',
        badgeCls: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    },

    // CRESCIMENTO & DISCIPLINA
    {
        id: 'cresc-1',
        pillar: 'crescimento',
        badge: 'Crescimento & Atitude',
        emoji: '🚀',
        title: 'Você quer crescer? Ganhar mais?',
        body: 'Depende exclusivamente de você! Quem tem disciplina, capricho e entrega resultado todos os dias sempre é visto e valorizado.',
        cta: '💪 Depende de Mim — OK!',
        gradient: 'from-indigo-900 via-purple-950 to-slate-950',
        badgeCls: 'bg-indigo-400/20 text-indigo-200 border-indigo-400/40',
        buttonCls: 'bg-indigo-400 hover:bg-indigo-300 text-slate-950',
    },
    {
        id: 'cresc-2',
        pillar: 'crescimento',
        badge: 'Mentalidade Campeã',
        emoji: '💡',
        title: 'Disciplina faz o que a vontade não faz!',
        body: 'Fazer bem feito mesmo quando ninguém está olhando é o que separa quem fica parado de quem cresce aqui dentro.',
        cta: '✅ Entendido, Pra Cima!',
        gradient: 'from-violet-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-violet-400/20 text-violet-200 border-violet-400/40',
        buttonCls: 'bg-violet-400 hover:bg-violet-300 text-slate-950',
    },
    {
        id: 'cresc-3',
        pillar: 'crescimento',
        badge: 'Valorização',
        emoji: '⭐',
        title: 'Seu futuro é construído no turno de hoje!',
        body: 'Atitude, pontualidade, organização e qualidade. Quem veste a camisa cresce junto com a empresa!',
        cta: '🚀 Vamos Pra Cima!',
        gradient: 'from-indigo-950 via-slate-900 to-slate-950',
        badgeCls: 'bg-indigo-400/20 text-indigo-200 border-indigo-400/40',
        buttonCls: 'bg-indigo-400 hover:bg-indigo-300 text-slate-950',
    },
];

const INTERVAL_MS = 2 * 60 * 60 * 1000; // A cada 2 horas durante o turno
const MAX_PER_DAY = 4;

interface StoredPromptState {
    date: string;
    lastShownAt: number;
    shownIds: string[];
    count: number;
}

const getFirstName = (username?: string): string => {
    const clean = String(username || '').trim();
    if (!clean) return '';
    const first = clean.split(/[\s._-]+/)[0];
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
};

const pickNextMessage = (shownIds: string[], countToday: number): MotivationMessage => {
    // Alterna os 4 pilares na ordem natural do turno: Segurança -> Organização -> Metas -> Crescimento
    const pillarOrder: Pillar[] = ['seguranca', 'organizacao', 'metas', 'crescimento'];
    const targetPillar = pillarOrder[countToday % pillarOrder.length];

    const unseenInPillar = MESSAGES.filter(m => m.pillar === targetPillar && !shownIds.includes(m.id));
    if (unseenInPillar.length > 0) {
        return unseenInPillar[Math.floor(Math.random() * unseenInPillar.length)];
    }

    const unseenAny = MESSAGES.filter(m => !shownIds.includes(m.id));
    if (unseenAny.length > 0) {
        return unseenAny[Math.floor(Math.random() * unseenAny.length)];
    }

    return MESSAGES[countToday % MESSAGES.length];
};

const ShiftMotivationPrompt: React.FC<ShiftMotivationPromptProps> = ({ currentUser }) => {
    const [activeMessage, setActiveMessage] = useState<MotivationMessage | null>(null);

    const isGestorOrAdmin =
        !currentUser ||
        currentUser.role === 'admin' ||
        currentUser.role === 'gestor' ||
        currentUser.username?.toLowerCase() === 'admin' ||
        currentUser.username?.toLowerCase() === 'gestor';

    useEffect(() => {
        if (isGestorOrAdmin || !currentUser?.username) return;

        const storageKey = `ita_motivation_prompt_${currentUser.username.toLowerCase()}`;
        const todayStr = new Date().toISOString().slice(0, 10);

        const readState = (): StoredPromptState => {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) {
                    const parsed = JSON.parse(raw) as StoredPromptState;
                    if (parsed.date === todayStr) return parsed;
                }
            } catch {
                // ignore
            }
            return { date: todayStr, lastShownAt: 0, shownIds: [], count: 0 };
        };

        const checkAndTrigger = () => {
            const st = readState();
            if (st.count >= MAX_PER_DAY) return;
            const elapsed = Date.now() - st.lastShownAt;
            if (st.lastShownAt === 0 || elapsed >= INTERVAL_MS) {
                const msg = pickNextMessage(st.shownIds, st.count);
                setActiveMessage(msg);
            }
        };

        // 1ª checagem suave após 5 segundos ao entrar no sistema
        const initialTimer = setTimeout(checkAndTrigger, 5000);
        // Checagem periódica a cada 5 minutos para disparar no decorrer do turno
        const periodicInterval = setInterval(checkAndTrigger, 5 * 60 * 1000);

        return () => {
            clearTimeout(initialTimer);
            clearInterval(periodicInterval);
        };
    }, [currentUser, isGestorOrAdmin]);

    const handleAcknowledge = () => {
        if (!activeMessage || !currentUser?.username) {
            setActiveMessage(null);
            return;
        }
        const storageKey = `ita_motivation_prompt_${currentUser.username.toLowerCase()}`;
        const todayStr = new Date().toISOString().slice(0, 10);
        try {
            const raw = localStorage.getItem(storageKey);
            let st: StoredPromptState = { date: todayStr, lastShownAt: 0, shownIds: [], count: 0 };
            if (raw) {
                const parsed = JSON.parse(raw) as StoredPromptState;
                if (parsed.date === todayStr) st = parsed;
            }
            const next: StoredPromptState = {
                date: todayStr,
                lastShownAt: Date.now(),
                shownIds: Array.from(new Set([...st.shownIds, activeMessage.id])),
                count: st.count + 1,
            };
            localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
            // ignore
        }
        setActiveMessage(null);
    };

    if (!activeMessage) return null;

    const firstName = getFirstName(currentUser?.username);

    return (
        <div className="fixed inset-0 z-[200] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
            <div className={`w-full max-w-sm rounded-3xl bg-gradient-to-br ${activeMessage.gradient} text-white p-6 shadow-2xl border border-white/15 space-y-5 text-center`}>
                <div className="flex flex-col items-center gap-2">
                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${activeMessage.badgeCls}`}>
                        {activeMessage.badge}
                    </span>
                    <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-4xl shadow-inner mt-1">
                        {activeMessage.emoji}
                    </div>
                </div>

                <div className="space-y-2">
                    {firstName && (
                        <p className="text-xs font-extrabold uppercase tracking-wider text-white/70">
                            Fala, {firstName}!
                        </p>
                    )}
                    <h3 className="text-xl font-black leading-tight text-white">
                        {activeMessage.title}
                    </h3>
                    <p className="text-sm text-slate-200 leading-relaxed font-medium">
                        {activeMessage.body}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleAcknowledge}
                    className={`w-full py-3.5 px-5 rounded-2xl font-black text-sm uppercase tracking-wide shadow-lg transition active:scale-95 cursor-pointer ${activeMessage.buttonCls}`}
                >
                    {activeMessage.cta}
                </button>
            </div>
        </div>
    );
};

export default ShiftMotivationPrompt;
