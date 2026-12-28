import React from 'react';

/** Bobina de Fio Máquina / Trefila (ilustração vetorial limpa) */
export const TrefilaCoilSvg: React.FC<{ className?: string }> = ({ className = 'w-11 h-7' }) => (
    <svg viewBox="0 0 64 38" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <ellipse cx="32" cy="19" rx="22" ry="12" opacity="0.95" />
        <ellipse cx="32" cy="19" rx="16" ry="8.5" opacity="0.75" />
        <ellipse cx="32" cy="19" rx="10" ry="5" opacity="0.6" />
        <path d="M10 19v5c0 6.6 9.8 11 22 11s22-4.4 22-11v-5" opacity="0.85" />
    </svg>
);

/** Treliça Espacial 3D (ilustração vetorial limpa) */
export const TrelicaTrussSvg: React.FC<{ className?: string }> = ({ className = 'w-12 h-7' }) => (
    <svg viewBox="0 0 72 34" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
        {/* Fio superior */}
        <line x1="6" y1="8" x2="66" y2="6" />
        {/* Fios inferiores */}
        <line x1="4" y1="27" x2="64" y2="25" />
        <line x1="10" y1="30" x2="70" y2="28" opacity="0.7" />
        {/* Zigue-zague sinusóide */}
        <polyline points="6,27 14,8 22,26 30,7 38,26 46,7 54,25 62,6 68,25" />
        <polyline points="11,29 19,8 27,28 35,7 43,28 51,7 59,27 66,6" opacity="0.55" />
    </svg>
);

/** Malha Pop / Tela Soldada (ilustração vetorial limpa) */
export const MalhaGridSvg: React.FC<{ className?: string }> = ({ className = 'w-11 h-7' }) => (
    <svg viewBox="0 0 64 36" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
        {/* Perspectiva leve de grade soldada */}
        <path d="M8 9h48M6 16h50M5 23h52M4 30h54" />
        <path d="M14 5L10 33M24 5L21 33M34 5L32 33M44 5L43 33M54 5L54 33" />
    </svg>
);

/** Caminhão de Transporte / Transferência (ilustração vetorial limpa) */
export const TransferTruckSvg: React.FC<{ className?: string }> = ({ className = 'w-11 h-7' }) => (
    <svg viewBox="0 0 64 36" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <rect x="4" y="8" width="35" height="19" rx="2.5" />
        <path d="M39 14h11.5l6.5 6.5V27H39V14z" />
        <circle cx="16" cy="29" r="4" fill="currentColor" fillOpacity="0.2" />
        <circle cx="48" cy="29" r="4" fill="currentColor" fillOpacity="0.2" />
        <line x1="10" y1="15" x2="26" y2="15" opacity="0.7" />
        <line x1="10" y1="20" x2="21" y2="20" opacity="0.7" />
    </svg>
);

/** Entrada de Matéria-Prima / Recebimento com Seta (ilustração vetorial limpa) */
export const ReceivingDockSvg: React.FC<{ className?: string }> = ({ className = 'w-11 h-7' }) => (
    <svg viewBox="0 0 64 36" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <path d="M32 4v15m0 0l-6-6m6 6l6-6" />
        <path d="M10 21v8a3 3 0 003 3h38a3 3 0 003-3v-8" />
        <line x1="18" y1="26" x2="46" y2="26" opacity="0.7" />
    </svg>
);

/** Capacete / Requisições de EPI & Peças (ilustração vetorial limpa) */
export const RequestsSafetySvg: React.FC<{ className?: string }> = ({ className = 'w-10 h-7' }) => (
    <svg viewBox="0 0 64 36" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <path d="M14 24a18 18 0 0136 0" />
        <path d="M9 24h46a2 2 0 010 4H9a2 2 0 010-4z" />
        <path d="M32 6v14M25 10l2 10M39 10l-2 10" opacity="0.75" />
    </svg>
);
