import React, { useState, useEffect, useRef } from 'react';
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
    celebrationText: string;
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
        celebrationText: '🛡️ SEGURANÇA 100%!',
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
        celebrationText: '🛡️ ZERO ACIDENTE!',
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
        celebrationText: '🦺 EXEMPLO DE SEGURANÇA!',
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
        celebrationText: '✨ POSTO PADRÃO OURO!',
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
        celebrationText: '✨ NOTA 10 NA ISO 9001!',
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
        celebrationText: '✨ CAPRICHO TOTAL!',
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
        celebrationText: '🔥 RUMO À META!',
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
        celebrationText: '⚡ RITMO DE CAMPEÃO!',
        gradient: 'from-orange-900 via-slate-900 to-slate-950',
        badgeCls: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    },
    {
        id: 'meta-3',
        pillar: 'metas',
        badge: 'Compromisso',
        emoji: '🏆',
        title: 'Foco total no turno de hoje!',
        body: 'Confira se todos os lotes estão pesados e apontados certinho. Resultado se conquista nos detalhes!',
        cta: '👍 Tô Focado!',
        celebrationText: '🏆 FOCO TOTAL!',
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
        celebrationText: '🚀 PRA CIMA, CAMPEÃO!',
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
        celebrationText: '🚀 ATITUDE DE VENCEDOR!',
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
        celebrationText: '⭐ VOCÊ FAZ A DIFERENÇA!',
        gradient: 'from-indigo-950 via-slate-900 to-slate-950',
        badgeCls: 'bg-indigo-400/20 text-indigo-200 border-indigo-400/40',
        buttonCls: 'bg-indigo-400 hover:bg-indigo-300 text-slate-950',
    },
];

// Dispara em cada novo acesso + a cada 30 min se ficar com a tela aberta continuamente
const REPEAT_WHILE_OPEN_MS = 30 * 60 * 1000;

interface StoredPromptState {
    lastId: string;
    shownIds: string[];
    count: number;
}

interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    color: string;
    rotation: number;
    vRot: number;
    alpha: number;
    gravity: number;
    shape: 'rect' | 'circle' | 'star' | 'emoji';
    emoji?: string;
}

const getFirstName = (username?: string): string => {
    const clean = String(username || '').trim();
    if (!clean) return '';
    const first = clean.split(/[\s._-]+/)[0];
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
};

const pickNextMessage = (shownIds: string[], lastId: string, count: number): MotivationMessage => {
    const pillarOrder: Pillar[] = ['seguranca', 'organizacao', 'metas', 'crescimento'];
    const targetPillar = pillarOrder[count % pillarOrder.length];

    const unseenInPillar = MESSAGES.filter(m => m.pillar === targetPillar && !shownIds.includes(m.id));
    if (unseenInPillar.length > 0) {
        return unseenInPillar[Math.floor(Math.random() * unseenInPillar.length)];
    }

    const inPillarNotLast = MESSAGES.filter(m => m.pillar === targetPillar && m.id !== lastId);
    if (inPillarNotLast.length > 0) {
        return inPillarNotLast[Math.floor(Math.random() * inPillarNotLast.length)];
    }

    return MESSAGES[count % MESSAGES.length];
};

const ShiftMotivationPrompt: React.FC<ShiftMotivationPromptProps> = ({ currentUser }) => {
    const [activeMessage, setActiveMessage] = useState<MotivationMessage | null>(null);
    const [celebration, setCelebration] = useState<{ pillar: Pillar; text: string } | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const isGestorOrAdmin =
        !currentUser ||
        currentUser.role === 'admin' ||
        currentUser.role === 'gestor' ||
        currentUser.username?.toLowerCase() === 'admin' ||
        currentUser.username?.toLowerCase() === 'gestor';

    useEffect(() => {
        if (isGestorOrAdmin || !currentUser?.username) return;

        const storageKey = `ita_motivation_v2_${currentUser.username.toLowerCase()}`;

        const readState = (): StoredPromptState => {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) return JSON.parse(raw) as StoredPromptState;
            } catch {
                // ignore
            }
            return { lastId: '', shownIds: [], count: 0 };
        };

        const triggerNow = () => {
            const st = readState();
            const msg = pickNextMessage(st.shownIds, st.lastId, st.count);
            setActiveMessage(msg);
        };

        // Dispara logo ao acessar (2 segundos após entrar na tela)
        const initialTimer = setTimeout(triggerNow, 2000);
        // E se ficar com a tela aberta direto, manda outro a cada 30 min
        const periodicInterval = setInterval(triggerNow, REPEAT_WHILE_OPEN_MS);

        return () => {
            clearTimeout(initialTimer);
            clearInterval(periodicInterval);
        };
    }, [currentUser, isGestorOrAdmin]);

    // Show de partículas no Canvas — 1 espetáculo diferente por pilar!
    useEffect(() => {
        if (!celebration) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const W = (canvas.width = window.innerWidth);
        const H = (canvas.height = window.innerHeight);

        const particles: Particle[] = [];

        if (celebration.pillar === 'seguranca') {
            // SHOW 1: Explosão radial verde-esmeralda + escudos e checks
            const colors = ['#10b981', '#34d399', '#2dd4bf', '#ffffff', '#a7f3d0'];
            for (let i = 0; i < 85; i++) {
                const angle = (Math.PI * 2 * i) / 85 + (Math.random() - 0.5) * 0.25;
                const speed = 4 + Math.random() * 10;
                const isEmoji = i % 9 === 0;
                particles.push({
                    x: W / 2,
                    y: H / 2,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed - 2,
                    size: isEmoji ? 22 : 6 + Math.random() * 6,
                    color: colors[i % colors.length],
                    rotation: Math.random() * Math.PI * 2,
                    vRot: (Math.random() - 0.5) * 0.25,
                    alpha: 1,
                    gravity: 0.16,
                    shape: isEmoji ? 'emoji' : i % 2 === 0 ? 'circle' : 'rect',
                    emoji: i % 18 === 0 ? '🛡️' : '✅',
                });
            }
        } else if (celebration.pillar === 'organizacao') {
            // SHOW 2: Chuva de estrelas douradas e azuis brilhantes do topo
            const colors = ['#38bdf8', '#0ea5e9', '#facc15', '#fef08a', '#ffffff'];
            for (let i = 0; i < 95; i++) {
                const isEmoji = i % 11 === 0;
                particles.push({
                    x: Math.random() * W,
                    y: -20 - Math.random() * 180,
                    vx: (Math.random() - 0.5) * 3,
                    vy: 4 + Math.random() * 6,
                    size: isEmoji ? 22 : 7 + Math.random() * 6,
                    color: colors[i % colors.length],
                    rotation: Math.random() * Math.PI * 2,
                    vRot: (Math.random() - 0.5) * 0.2,
                    alpha: 1,
                    gravity: 0.1,
                    shape: isEmoji ? 'emoji' : 'star',
                    emoji: i % 22 === 0 ? '✨' : '⭐',
                });
            }
        } else if (celebration.pillar === 'metas') {
            // SHOW 3: Fogos de artifício duplos dourado/laranja/vermelho!
            const colors = ['#f59e0b', '#fbbf24', '#fb923c', '#ef4444', '#fef08a', '#ffffff'];
            const centers = [
                { x: W * 0.3, y: H * 0.35 },
                { x: W * 0.7, y: H * 0.3 },
                { x: W * 0.5, y: H * 0.5 },
            ];
            centers.forEach((c, cIdx) => {
                for (let i = 0; i < 38; i++) {
                    const angle = Math.random() * Math.PI * 2;
                    const speed = 3 + Math.random() * 9;
                    const isEmoji = i === 0 || i === 1;
                    particles.push({
                        x: c.x,
                        y: c.y,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed,
                        size: isEmoji ? 24 : 5 + Math.random() * 5,
                        color: colors[(i + cIdx) % colors.length],
                        rotation: Math.random() * Math.PI * 2,
                        vRot: (Math.random() - 0.5) * 0.3,
                        alpha: 1,
                        gravity: 0.14,
                        shape: isEmoji ? 'emoji' : i % 3 === 0 ? 'star' : 'rect',
                        emoji: cIdx === 0 ? '🔥' : cIdx === 1 ? '🎯' : '🏆',
                    });
                }
            });
        } else {
            // SHOW 4 (Crescimento): Canhão duplo de confete colorido + foguetes subindo!
            const colors = ['#6366f1', '#a855f7', '#ec4899', '#facc15', '#22d3ee', '#10b981'];
            for (let i = 0; i < 110; i++) {
                const fromLeft = i % 2 === 0;
                const isEmoji = i % 14 === 0;
                particles.push({
                    x: fromLeft ? 10 : W - 10,
                    y: H - 20,
                    vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 11),
                    vy: -(11 + Math.random() * 10),
                    size: isEmoji ? 24 : 7 + Math.random() * 6,
                    color: colors[i % colors.length],
                    rotation: Math.random() * Math.PI * 2,
                    vRot: (Math.random() - 0.5) * 0.35,
                    alpha: 1,
                    gravity: 0.24,
                    shape: isEmoji ? 'emoji' : 'rect',
                    emoji: i % 28 === 0 ? '🚀' : '💪',
                });
            }
        }

        const drawStar = (cx: number, cy: number, spikes: number, outerR: number, innerR: number) => {
            let rot = (Math.PI / 2) * 3;
            const step = Math.PI / spikes;
            ctx.beginPath();
            ctx.moveTo(cx, cy - outerR);
            for (let i = 0; i < spikes; i++) {
                ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
                rot += step;
                ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
                rot += step;
            }
            ctx.closePath();
            ctx.fill();
        };

        let rafId = 0;
        const startTime = performance.now();
        const DURATION = 1900;

        const animate = (now: number) => {
            const elapsed = now - startTime;
            ctx.clearRect(0, 0, W, H);

            const fadeFactor = elapsed > 1200 ? Math.max(0, 1 - (elapsed - 1200) / 700) : 1;

            for (const p of particles) {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += p.gravity;
                p.vx *= 0.99;
                p.rotation += p.vRot;

                ctx.save();
                ctx.globalAlpha = Math.max(0, p.alpha * fadeFactor);
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation);
                ctx.fillStyle = p.color;

                if (p.shape === 'emoji' && p.emoji) {
                    ctx.font = `${p.size}px sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(p.emoji, 0, 0);
                } else if (p.shape === 'circle') {
                    ctx.beginPath();
                    ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
                    ctx.fill();
                } else if (p.shape === 'star') {
                    drawStar(0, 0, 5, p.size, p.size * 0.45);
                } else {
                    ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
                }
                ctx.restore();
            }

            if (elapsed < DURATION) {
                rafId = requestAnimationFrame(animate);
            } else {
                setCelebration(null);
            }
        };

        rafId = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(rafId);
    }, [celebration]);

    const handleAcknowledge = () => {
        if (!activeMessage) return;

        // Dispara o show de celebração específico desse pilar!
        setCelebration({
            pillar: activeMessage.pillar,
            text: activeMessage.celebrationText,
        });

        if (currentUser?.username) {
            const storageKey = `ita_motivation_v2_${currentUser.username.toLowerCase()}`;
            try {
                const raw = localStorage.getItem(storageKey);
                let st: StoredPromptState = { lastId: '', shownIds: [], count: 0 };
                if (raw) st = JSON.parse(raw) as StoredPromptState;
                const nextShown = Array.from(new Set([...st.shownIds, activeMessage.id]));
                const resetShown = nextShown.length >= MESSAGES.length ? [activeMessage.id] : nextShown;
                localStorage.setItem(
                    storageKey,
                    JSON.stringify({
                        lastId: activeMessage.id,
                        shownIds: resetShown,
                        count: st.count + 1,
                    })
                );
            } catch {
                // ignore
            }
        }
        setActiveMessage(null);
    };

    const firstName = getFirstName(currentUser?.username);

    return (
        <>
            {/* Show de Confete / Fogos / Estrelas / Escudos em Tela Cheia (não bloqueia toque) */}
            {celebration && (
                <div className="fixed inset-0 z-[210] pointer-events-none flex items-center justify-center">
                    <canvas ref={canvasRef} className="fixed inset-0 w-full h-full" />
                    <div className="relative z-10 px-6 py-3 rounded-2xl bg-slate-950/85 border-2 border-white/30 text-white font-black text-lg sm:text-2xl tracking-tight shadow-2xl animate-bounce">
                        {celebration.text}
                    </div>
                </div>
            )}

            {/* Modal da Pergunta / Motivação */}
            {activeMessage && (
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
            )}
        </>
    );
};

export default ShiftMotivationPrompt;
