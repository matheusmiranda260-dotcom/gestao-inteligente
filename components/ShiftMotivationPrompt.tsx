import React, { useState, useEffect, useRef } from 'react';
import type { Page, User } from '../types';
import {
    MotivationPillar,
    MotivationSystemConfig,
    DirectEmployeeNotice,
    PILLAR_STYLES,
    loadMotivationConfig,
    markDirectNoticeRead,
} from '../services/motivationConfigService';
import {
    loadMonthlyChaEvaluations,
    formatMonthLabel,
} from '../services/monthlyChaService';

interface ShiftMotivationPromptProps {
    currentUser: User | null;
    setPage?: (page: Page) => void;
}

type Pillar = 'seguranca' | 'organizacao' | 'metas' | 'crescimento';

interface ActivePromptPayload {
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
    isDirectNotice?: boolean;
    actionPage?: 'peopleManagement' | 'none';
}

interface StoredPromptState {
    lastId: string;
    shownIds: string[];
    count: number;
    lastShownAt?: number;
    lastShownDate?: string;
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

const toCanvasPillar = (pillar: MotivationPillar): Pillar =>
    pillar === 'aviso' ? 'crescimento' : pillar;

const pickNextMessage = (
    cfg: MotivationSystemConfig,
    shownIds: string[],
    lastId: string,
    count: number
): ActivePromptPayload | null => {
    const pool = (cfg.messages || []).filter(m => m.active !== false);
    if (pool.length === 0) return null;

    const pillarOrder: Pillar[] = ['seguranca', 'organizacao', 'metas', 'crescimento'];
    const targetPillar = pillarOrder[count % pillarOrder.length];

    let chosen =
        pool.find(m => m.pillar === targetPillar && !shownIds.includes(m.id)) ||
        pool.find(m => !shownIds.includes(m.id)) ||
        pool.find(m => m.pillar === targetPillar && m.id !== lastId) ||
        pool[count % pool.length];

    if (!chosen) chosen = pool[0];
    const style = PILLAR_STYLES[chosen.pillar] || PILLAR_STYLES.organizacao;

    return {
        id: chosen.id,
        pillar: toCanvasPillar(chosen.pillar),
        badge: chosen.badge || style.label,
        emoji: chosen.emoji || style.defaultEmoji,
        title: chosen.title,
        body: chosen.body,
        cta: chosen.cta || '✅ OK!',
        celebrationText: chosen.celebrationText || '🔥 PRA CIMA!',
        gradient: style.gradient,
        badgeCls: style.badgeCls,
        buttonCls: style.buttonCls,
    };
};

const findPendingDirectNotice = (
    cfg: MotivationSystemConfig,
    user: User,
    sessionShownNoticeIds: Set<string>
): DirectEmployeeNotice | null => {
    const notices = (cfg.directNotices || []).filter(n => n.active);
    for (const notice of notices) {
        const matchesUser =
            notice.targetEmployeeId === 'ALL' ||
            (user.employeeId && notice.targetEmployeeId === user.employeeId);
        if (!matchesUser) continue;

        if (notice.showMode === 'always') {
            if (!sessionShownNoticeIds.has(notice.id)) return notice;
            continue;
        }

        const alreadyRead = (notice.readBy || []).some(
            r =>
                (user.employeeId && r.employeeId === user.employeeId) ||
                r.userId === user.id ||
                r.username.toLowerCase() === user.username.toLowerCase()
        );
        if (!alreadyRead) return notice;
    }
    return null;
};

const ShiftMotivationPrompt: React.FC<ShiftMotivationPromptProps> = ({ currentUser, setPage }) => {
    const [activeMessage, setActiveMessage] = useState<ActivePromptPayload | null>(null);
    const [celebration, setCelebration] = useState<{ pillar: Pillar; text: string } | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const sessionShownNoticesRef = useRef<Set<string>>(new Set());
    const activeMessageRef = useRef<ActivePromptPayload | null>(null);
    activeMessageRef.current = activeMessage;

    const isGestorOrAdmin =
        !currentUser ||
        currentUser.role === 'admin' ||
        currentUser.role === 'gestor' ||
        currentUser.username?.toLowerCase() === 'admin' ||
        currentUser.username?.toLowerCase() === 'gestor';

    useEffect(() => {
        if (isGestorOrAdmin || !currentUser?.username) return;

        let cancelled = false;
        let periodicTimer: ReturnType<typeof setInterval> | null = null;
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

        const evaluateAndTrigger = async (isInitialAccess: boolean) => {
            if (cancelled || activeMessageRef.current) return;

            // 0. Prioridade ABSOLUTA: Avaliação CHA aguardando leitura e resposta do colaborador!
            if (currentUser.employeeId && !sessionShownNoticesRef.current.has('unread_cha_eval')) {
                try {
                    const allCha = await loadMonthlyChaEvaluations();
                    if (cancelled) return;
                    const unreadCha = allCha
                        .filter(ev => ev.employeeId === currentUser.employeeId && !ev.acknowledgedAt)
                        .sort((a, b) => b.month.localeCompare(a.month))[0];
                    if (unreadCha) {
                        const style = PILLAR_STYLES.aviso;
                        sessionShownNoticesRef.current.add('unread_cha_eval');
                        setActiveMessage({
                            id: `cha-unread-${unreadCha.id}`,
                            pillar: 'crescimento',
                            badge: 'Nova Avaliação CHA',
                            emoji: '⭐',
                            title: `Sua avaliação de ${formatMonthLabel(unreadCha.month)} saiu!`,
                            body: 'O gestor já lançou suas notas de Conhecimento, Habilidade e Atitude. Clique abaixo para ler, dar seu OK e deixar seu comentário!',
                            cta: '👀 Ler e Responder Agora',
                            celebrationText: '⭐ RUMO À EVOLUÇÃO!',
                            gradient: style.gradient,
                            badgeCls: style.badgeCls,
                            buttonCls: style.buttonCls,
                            isDirectNotice: true,
                            actionPage: 'peopleManagement',
                        });
                        return;
                    }
                } catch {
                    // ignore
                }
            }

            const cfg = await loadMotivationConfig();
            if (cancelled) return;

            // 1. Prioridade máxima: Aviso Direto do Gestor (ex: Nova Avaliação Feita!)
            const pendingNotice = findPendingDirectNotice(cfg, currentUser, sessionShownNoticesRef.current);
            if (pendingNotice) {
                const style = PILLAR_STYLES.aviso;
                sessionShownNoticesRef.current.add(pendingNotice.id);
                setActiveMessage({
                    id: pendingNotice.id,
                    pillar: 'crescimento',
                    badge: 'Aviso do Gestor',
                    emoji: pendingNotice.emoji || '📢',
                    title: pendingNotice.title,
                    body: pendingNotice.body,
                    cta: pendingNotice.cta || '✅ OK, Entendido!',
                    celebrationText: '⭐ CIENTE! PRA CIMA!',
                    gradient: style.gradient,
                    badgeCls: style.badgeCls,
                    buttonCls: style.buttonCls,
                    isDirectNotice: true,
                    actionPage: pendingNotice.actionPage,
                });
                return;
            }

            // 2. Frases rotativas automáticas (respeita 100% as regras do gestor)
            if (!cfg.enabled) return;

            const st = readState();
            const todayStr = new Date().toISOString().slice(0, 10);
            const nowMs = Date.now();
            const intervalMs = Math.max(0, cfg.intervalMinutes || 0) * 60 * 1000;

            if (cfg.oncePerDay && st.lastShownDate === todayStr) {
                return;
            }

            if (isInitialAccess) {
                if (!cfg.showOnEveryAccess && intervalMs > 0 && st.lastShownAt && nowMs - st.lastShownAt < intervalMs) {
                    return;
                }
            } else {
                // Disparo periódico com tela aberta
                if (intervalMs <= 0) return;
                if (st.lastShownAt && nowMs - st.lastShownAt < intervalMs) return;
            }

            const msg = pickNextMessage(cfg, st.shownIds, st.lastId, st.count);
            if (msg) setActiveMessage(msg);
        };

        const initialTimer = setTimeout(async () => {
            await evaluateAndTrigger(true);
            if (cancelled) return;
            // Checa periodicamente a cada 2 min se já deu o intervalo ou se chegou um aviso novo do gestor
            periodicTimer = setInterval(() => {
                evaluateAndTrigger(false);
            }, 2 * 60 * 1000);
        }, 2000);

        return () => {
            cancelled = true;
            clearTimeout(initialTimer);
            if (periodicTimer) clearInterval(periodicTimer);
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
        const rings: { x: number; y: number; r: number; maxR: number; color: string; alpha: number }[] = [];

        const spawnWave = (wave: number) => {
            if (celebration.pillar === 'seguranca') {
                // SHOW 1: Ondas luminosas + explosão radial verde-esmeralda + escudos e checks
                const colors = ['#10b981', '#34d399', '#2dd4bf', '#ffffff', '#6ee7b7', '#facc15'];
                const cx = wave === 0 ? W / 2 : wave === 1 ? W * 0.3 : W * 0.7;
                const cy = wave === 0 ? H * 0.48 : H * 0.38;
                rings.push({ x: cx, y: cy, r: 10, maxR: Math.max(W, H) * 0.45, color: '#34d399', alpha: 0.85 });
                for (let i = 0; i < 65; i++) {
                    const angle = (Math.PI * 2 * i) / 65 + (Math.random() - 0.5) * 0.2;
                    const speed = 4 + Math.random() * 11;
                    const isEmoji = i % 8 === 0;
                    particles.push({
                        x: cx,
                        y: cy,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed - 2.5,
                        size: isEmoji ? 28 : 7 + Math.random() * 7,
                        color: colors[i % colors.length],
                        rotation: Math.random() * Math.PI * 2,
                        vRot: (Math.random() - 0.5) * 0.25,
                        alpha: 1,
                        gravity: 0.14,
                        shape: isEmoji ? 'emoji' : i % 2 === 0 ? 'star' : 'rect',
                        emoji: i % 16 === 0 ? '🛡️' : '✅',
                    });
                }
            } else if (celebration.pillar === 'organizacao') {
                // SHOW 2: Cascata contínua de estrelas douradas e azuis + explosão de brilhos
                const colors = ['#38bdf8', '#0ea5e9', '#facc15', '#fef08a', '#ffffff', '#7dd3fc'];
                rings.push({ x: W / 2, y: H * 0.45, r: 10, maxR: Math.max(W, H) * 0.4, color: '#facc15', alpha: 0.75 });
                for (let i = 0; i < 75; i++) {
                    const isEmoji = i % 10 === 0;
                    particles.push({
                        x: Math.random() * W,
                        y: -20 - Math.random() * 140,
                        vx: (Math.random() - 0.5) * 4,
                        vy: 3.5 + Math.random() * 6.5,
                        size: isEmoji ? 28 : 8 + Math.random() * 7,
                        color: colors[i % colors.length],
                        rotation: Math.random() * Math.PI * 2,
                        vRot: (Math.random() - 0.5) * 0.22,
                        alpha: 1,
                        gravity: 0.08,
                        shape: isEmoji ? 'emoji' : 'star',
                        emoji: i % 20 === 0 ? '✨' : '⭐',
                    });
                }
            } else if (celebration.pillar === 'metas') {
                // SHOW 3: Show de fogos de artifício em cascata (6 explosões sequenciais!)
                const colors = ['#f59e0b', '#fbbf24', '#fb923c', '#ef4444', '#fef08a', '#ffffff'];
                const spots = [
                    { x: W * 0.25, y: H * 0.32, e: '🔥' },
                    { x: W * 0.75, y: H * 0.28, e: '🎯' },
                    { x: W * 0.5, y: H * 0.45, e: '🏆' },
                    { x: W * 0.3, y: H * 0.55, e: '⚡' },
                    { x: W * 0.72, y: H * 0.52, e: '🔥' },
                    { x: W * 0.5, y: H * 0.25, e: '🏆' },
                ];
                const pair = spots.slice(wave * 2, wave * 2 + 2);
                pair.forEach((c, cIdx) => {
                    rings.push({ x: c.x, y: c.y, r: 8, maxR: Math.max(W, H) * 0.35, color: '#fbbf24', alpha: 0.9 });
                    for (let i = 0; i < 48; i++) {
                        const angle = Math.random() * Math.PI * 2;
                        const speed = 3 + Math.random() * 11;
                        const isEmoji = i < 3;
                        particles.push({
                            x: c.x,
                            y: c.y,
                            vx: Math.cos(angle) * speed,
                            vy: Math.sin(angle) * speed,
                            size: isEmoji ? 28 : 6 + Math.random() * 6,
                            color: colors[(i + cIdx) % colors.length],
                            rotation: Math.random() * Math.PI * 2,
                            vRot: (Math.random() - 0.5) * 0.32,
                            alpha: 1,
                            gravity: 0.13,
                            shape: isEmoji ? 'emoji' : i % 3 === 0 ? 'star' : 'rect',
                            emoji: c.e,
                        });
                    }
                });
            } else {
                // SHOW 4 (Crescimento): 3 rajadas de canhão duplo de confete colorido + foguetes!
                const colors = ['#6366f1', '#a855f7', '#ec4899', '#facc15', '#22d3ee', '#10b981', '#ffffff'];
                rings.push({ x: W / 2, y: H * 0.5, r: 10, maxR: Math.max(W, H) * 0.45, color: '#a855f7', alpha: 0.75 });
                for (let i = 0; i < 85; i++) {
                    const fromLeft = i % 2 === 0;
                    const isEmoji = i % 11 === 0;
                    particles.push({
                        x: fromLeft ? 12 : W - 12,
                        y: H - 15,
                        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 12),
                        vy: -(12 + Math.random() * 11),
                        size: isEmoji ? 28 : 8 + Math.random() * 7,
                        color: colors[i % colors.length],
                        rotation: Math.random() * Math.PI * 2,
                        vRot: (Math.random() - 0.5) * 0.35,
                        alpha: 1,
                        gravity: 0.22,
                        shape: isEmoji ? 'emoji' : i % 4 === 0 ? 'star' : 'rect',
                        emoji: i % 22 === 0 ? '🚀' : '💪',
                    });
                }
            }
        };

        // Dispara 3 ondas em sequência para um show longo e impactante!
        spawnWave(0);
        const w1 = setTimeout(() => spawnWave(1), 750);
        const w2 = setTimeout(() => spawnWave(2), 1500);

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
        const DURATION = 3800;

        const animate = (now: number) => {
            const elapsed = now - startTime;
            ctx.clearRect(0, 0, W, H);

            const fadeFactor = elapsed > 2900 ? Math.max(0, 1 - (elapsed - 2900) / 900) : 1;

            // Anéis luminosos expansivos
            for (const rg of rings) {
                rg.r += 8;
                rg.alpha *= 0.94;
                if (rg.alpha > 0.02 && rg.r < rg.maxR) {
                    ctx.save();
                    ctx.globalAlpha = rg.alpha * fadeFactor;
                    ctx.strokeStyle = rg.color;
                    ctx.lineWidth = 5;
                    ctx.beginPath();
                    ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                }
            }

            for (const p of particles) {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += p.gravity;
                p.vx *= 0.992;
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
        return () => {
            clearTimeout(w1);
            clearTimeout(w2);
            cancelAnimationFrame(rafId);
        };
    }, [celebration]);

    const handleAcknowledge = () => {
        if (!activeMessage) return;

        // Dispara o show de celebração específico desse pilar!
        setCelebration({
            pillar: activeMessage.pillar,
            text: activeMessage.celebrationText,
        });

        if (activeMessage.isDirectNotice) {
            if (currentUser) {
                markDirectNoticeRead(activeMessage.id, {
                    userId: currentUser.id,
                    employeeId: currentUser.employeeId,
                    username: currentUser.username,
                }).catch(() => {});
            }
            if (activeMessage.actionPage === 'peopleManagement' && setPage) {
                setPage('peopleManagement');
            }
            setActiveMessage(null);
            return;
        }

        if (currentUser?.username) {
            const storageKey = `ita_motivation_v2_${currentUser.username.toLowerCase()}`;
            try {
                const raw = localStorage.getItem(storageKey);
                let st: StoredPromptState = { lastId: '', shownIds: [], count: 0 };
                if (raw) st = JSON.parse(raw) as StoredPromptState;
                const nextShown = Array.from(new Set([...st.shownIds, activeMessage.id]));
                const resetShown = nextShown.length >= 12 ? [activeMessage.id] : nextShown;
                localStorage.setItem(
                    storageKey,
                    JSON.stringify({
                        lastId: activeMessage.id,
                        shownIds: resetShown,
                        count: st.count + 1,
                        lastShownAt: Date.now(),
                        lastShownDate: new Date().toISOString().slice(0, 10),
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
                <div className="fixed inset-0 z-[210] pointer-events-none flex items-center justify-center p-4">
                    <canvas ref={canvasRef} className="fixed inset-0 w-full h-full" />
                    <div className="relative z-10 px-7 py-4 rounded-3xl bg-slate-950/90 border-2 border-amber-300/60 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_50px_rgba(251,191,36,0.45)] animate-bounce text-center">
                        <div>{celebration.text}</div>
                        {firstName && (
                            <div className="text-xs sm:text-sm font-extrabold text-amber-300 uppercase tracking-widest mt-1">
                                Bora fazer acontecer, {firstName}!
                            </div>
                        )}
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
