import React, { useState } from 'react';
import type { Page, User, Employee } from '../types';
import { fetchByColumn } from '../services/supabaseService';
import {
    ChartBarIcon,
    CogIcon,
    ClipboardListIcon,
    ArchiveIcon,
    UserGroupIcon,
    AdjustmentsIcon,
    DocumentTextIcon,
    WrenchScrewdriverIcon,
    ChatBubbleLeftRightIcon,
    StarIcon,
    ChevronRightIcon,
    DocumentReportIcon,
    LogoutIcon
} from './icons';

interface SidebarProps {
    page: Page;
    setPage: (page: Page) => void;
    currentUser: User | null;
    notificationCount?: number;
    pendingRequestsCount?: number;
    pendingMaintenanceCount?: number;
    isMobileMenuOpen?: boolean;
    onLogout?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({ page, setPage, currentUser, notificationCount, pendingRequestsCount = 0, pendingMaintenanceCount = 0, isMobileMenuOpen, onLogout }) => {
    const [isCollapsed, setIsCollapsed] = useState(false);
    const [expandedMenus, setExpandedMenus] = useState<string[]>(['stock']); // Default open
    const [assignedMachine, setAssignedMachine] = useState<string | null>(null);

    const isGestor = currentUser?.role === 'admin' || currentUser?.role === 'gestor' || currentUser?.username === 'admin';

    React.useEffect(() => {
        if (!isGestor && currentUser?.employeeId) {
            fetchByColumn<Employee>('employees', 'id', currentUser.employeeId)
                .then(emps => {
                    if (emps && emps.length > 0 && emps[0].assignedMachine) {
                        setAssignedMachine(emps[0].assignedMachine);
                    }
                })
                .catch(err => console.error("Error fetching employee assigned machine in Sidebar:", err));
        } else {
            setAssignedMachine(null);
        }
    }, [currentUser, isGestor]);

    const toggleMenu = (menu: string) => {
        setExpandedMenus(prev => prev.includes(menu) ? prev.filter(m => m !== menu) : [...prev, menu]);
    };

    React.useEffect(() => {
        if (['stock', 'stockAdd', 'stockTransfer', 'stockLabels'].includes(page)) {
            setExpandedMenus(prev => prev.includes('stock') ? prev : [...prev, 'stock']);
        } else if (['trefilaInProgress', 'trefilaPending', 'trefilaCompleted', 'trefilaReports', 'trefilaFechamentoOP', 'trefilaWeighing', 'trefilaRings', 'trefilaBitolaCheck', 'maintenance'].includes(page)) {
            setExpandedMenus(prev => prev.includes('trefila') ? prev : [...prev, 'trefila']);
        } else if (['trelicaInProgress', 'trelicaPending', 'trelicaCompleted', 'trelicaReports', 'trelicaFinalReport'].includes(page)) {
            setExpandedMenus(prev => prev.includes('trelica') ? prev : [...prev, 'trelica']);
        } else if (['malhaInProgress', 'malhaPending', 'malhaCompleted', 'malhaReports'].includes(page)) {
            setExpandedMenus(prev => prev.includes('malha') ? prev : [...prev, 'malha']);
        } else if (['peopleManagement', 'continuousImprovement', 'epiRequests'].includes(page)) {
            setExpandedMenus(prev => prev.includes('people') ? prev : [...prev, 'people']);
        }
    }, [page]);

    const hasPermission = (targetPage: Page): boolean => {
        if (!currentUser) return false;
        // Super-admin and gestores always have access to everything by default
        if (currentUser.username === 'admin' || currentUser.role === 'admin' || currentUser.role === 'gestor') return true;

        // Self-management for employees
        if (targetPage === 'peopleManagement' && currentUser.employeeId) return true;

        // Specific permissions check
        if (targetPage === 'pcpBoard') {
            if (currentUser.role === 'viewer') return true;
            return !!(
                currentUser.permissions?.pcpBoard ||
                currentUser.permissions?.productionScheduling ||
                currentUser.permissions?.trefilaControl ||
                currentUser.permissions?.trelicaControl ||
                currentUser.permissions?.malhaControl
            );
        }

        return !!currentUser.permissions?.[targetPage];
    };

    const u = currentUser?.username?.toLowerCase();

    const MenuItem = ({ target, label, icon: Icon, highlight = false }: { target: Page, label: string, icon: any, highlight?: boolean }) => {
        if (!hasPermission(target)) return null;

        return (
            <button
                onClick={() => setPage(target)}
                className={`sidebar-item ${page === target ? 'active' : ''}`}
                title={isCollapsed ? label : ''}
            >
                <div className="sidebar-item-icon">
                    <Icon className="w-full h-full" />
                </div>
                {!isCollapsed && (
                    <span className="sidebar-item-label flex items-center gap-2">
                        {label}
                        {highlight && <StarIcon className="h-3 w-3 text-yellow-400" />}
                    </span>
                )}
                {label === 'Gestão de Pessoas' && notificationCount && notificationCount > 0 && isCollapsed && (
                    <div className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full border border-[#0A2A3D]" />
                )}
            </button>
        );
    };

    const hasVisaoGeral = hasPermission('pcpBoard') || hasPermission('adminProcesses') || hasPermission('productionDashboard');
    const hasProducao = hasPermission('trefilaInProgress') || hasPermission('trefilaWeighing') || hasPermission('trefilaPending') || hasPermission('trefilaCompleted') || hasPermission('trefilaReports') || hasPermission('trefilaRings') || hasPermission('trefilaBitolaCheck') || hasPermission('maintenance') || hasPermission('trelicaInProgress') || hasPermission('trelicaPending') || hasPermission('trelicaCompleted') || hasPermission('trelicaReports') || hasPermission('malhaInProgress') || hasPermission('malhaPending') || hasPermission('malhaCompleted') || hasPermission('malhaReports') || hasPermission('laboratory') || hasPermission('productsManagement');
    const hasEstoque = hasPermission('stock') || hasPermission('stockAdd') || hasPermission('stockTransfer') || hasPermission('finishedGoods') || hasPermission('trelicaStock');
    const hasPessoas = hasPermission('peopleManagement') || hasPermission('continuousImprovement') || hasPermission('epiRequests');
    const hasGestao = hasPermission('qualitySgq') || hasPermission('statisticalControl') || hasPermission('maintenance') || hasPermission('reports') || hasPermission('laboratory') || hasPermission('documents') || hasPermission('workInstructions') || hasPermission('partsManager') || hasPermission('electrodesStock');
    const hasSistema = hasPermission('userManagement') || hasPermission('gaugesManager') || hasPermission('downtimeConfigs');

    return (
        <aside className={`sidebar no-print ${isCollapsed ? 'collapsed' : ''} ${isMobileMenuOpen ? 'mobile-open' : ''}`}>
            <div className="sidebar-header">
                {!isCollapsed && (
                    <div className="sidebar-logo">
                        <span className="text-[#00E5FF]">MSM</span> GESTÃO
                    </div>
                )}
                <button
                    onClick={() => setIsCollapsed(!isCollapsed)}
                    className="sidebar-toggle"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                        <path strokeLinecap="round" strokeLinejoin="round" d={isCollapsed ? "M11.25 4.5l7.5 7.5-7.5 7.5m-6-15l7.5 7.5-7.5 7.5" : "M18.75 19.5l-7.5-7.5 7.5-7.5m-6 15L5.25 12l7.5-7.5"} />
                    </svg>
                </button>
            </div>

            <div className="sidebar-content">
                {/* VISÃO GERAL */}
                {hasVisaoGeral && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '📊' : '📊 Visão Geral'}</div>
                        <MenuItem target="pcpBoard" label="Quadro PCP" icon={ClipboardListIcon} highlight />
                        <MenuItem target="adminProcesses" label="Processos ADM" icon={DocumentTextIcon} />
                    </div>
                )}

                {/* PRODUÇÃO */}
                {hasProducao && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '🏭' : '🏭 Produção'}</div>

                        {/* Trefila Collapsible */}
                        {(hasPermission('trefilaInProgress') || hasPermission('trefilaWeighing') || hasPermission('trefilaPending') || hasPermission('trefilaCompleted') || hasPermission('trefilaReports') || hasPermission('trefilaRings') || hasPermission('trefilaBitolaCheck') || hasPermission('maintenance')) && (
                            <>
                                <button
                                    onClick={() => toggleMenu('trefila')}
                                    className={`sidebar-item ${['trefilaInProgress', 'trefilaPending', 'trefilaCompleted', 'trefilaReports', 'trefilaFechamentoOP', 'trefilaWeighing', 'trefilaRings', 'trefilaBitolaCheck', 'maintenance'].includes(page) ? 'active' : ''} ${pendingMaintenanceCount > 0 ? '!bg-orange-500/20 !border !border-orange-400/80 !text-orange-100 shadow-[0_0_14px_rgba(249,115,22,0.45)]' : ''} justify-between gap-2 group`}
                                    title={isCollapsed ? 'Produção – Trefila' : ''}
                                >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <div className={`sidebar-item-icon shrink-0 ${pendingMaintenanceCount > 0 ? 'text-orange-400 animate-pulse' : ''}`}>
                                            <CogIcon className="w-full h-full" />
                                        </div>
                                        {!isCollapsed && (
                                            <span className="sidebar-item-label truncate">
                                                Produção – Trefila
                                            </span>
                                        )}
                                    </div>
                                    {!isCollapsed && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {pendingMaintenanceCount > 0 && (
                                                <span className="min-w-[22px] text-center px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-black leading-none shadow-sm ring-2 ring-orange-300/60 animate-pulse">
                                                    {pendingMaintenanceCount}
                                                </span>
                                            )}
                                            <ChevronRightIcon className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${pendingMaintenanceCount > 0 ? 'text-orange-300' : 'text-slate-500'} ${expandedMenus.includes('trefila') ? 'rotate-90' : ''}`} />
                                        </div>
                                    )}
                                </button>

                                {!isCollapsed && expandedMenus.includes('trefila') && (
                                    <div className="ml-4 pl-4 border-l border-slate-700/50 flex flex-col gap-0.5 mt-1 mb-2 animate-in slide-in-from-left-2 duration-200">
                                        {hasPermission('trefilaInProgress') && (
                                            <>
                                                <button onClick={() => setPage('trefilaInProgress')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaInProgress' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                    ⚙️ Em Produção (Geral)
                                                </button>
                                                <div className="flex gap-1 px-3 mb-2">
                                                    {(!assignedMachine || assignedMachine === 'Trefila 1') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Trefila 1'); setPage('trefilaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 1</button>
                                                    )}
                                                    {(!assignedMachine || assignedMachine === 'Trefila 2') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Trefila 2'); setPage('trefilaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 2</button>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                        {hasPermission('trefilaWeighing') && (
                                            <button onClick={() => setPage('trefilaWeighing')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaWeighing' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                ⚖️ Pesagem de Rolos
                                            </button>
                                        )}
                                        {hasPermission('trefilaPending') && (
                                            <button onClick={() => setPage('trefilaPending')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaPending' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📋 Próximas Produções
                                            </button>
                                        )}
                                        {hasPermission('trefilaCompleted') && (
                                            <button onClick={() => setPage('trefilaCompleted')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaCompleted' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📦 Produções Finalizadas
                                            </button>
                                        )}
                                        {hasPermission('trefilaReports') && (
                                            <button onClick={() => setPage('trefilaReports')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaReports' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📑 Relatórios de Turno
                                            </button>
                                        )}
                                        {(hasPermission('trefilaReports') || hasPermission('trefilaCompleted')) && (
                                            <button onClick={() => setPage('trefilaFechamentoOP')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaFechamentoOP' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📊 Fechamento OP (Rendimento)
                                            </button>
                                        )}
                                        {hasPermission('trefilaRings') && (
                                            <button onClick={() => setPage('trefilaRings')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaRings' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                💍 Simulação & Anéis
                                            </button>
                                        )}
                                        {hasPermission('trefilaBitolaCheck') && (
                                            <button onClick={() => setPage('trefilaBitolaCheck')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trefilaBitolaCheck' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                ⚖️ Aferir Bitola
                                            </button>
                                        )}
                                        {hasPermission('maintenance') && (
                                            <button onClick={() => setPage('maintenance')} className={`text-left text-[12px] font-semibold py-1.5 px-2.5 rounded-md transition-all flex items-center justify-between gap-2 ${page === 'maintenance' ? 'text-[#00E5FF] bg-white/10' : pendingMaintenanceCount > 0 ? 'bg-orange-500/20 border border-orange-400/70 text-orange-100 hover:bg-orange-500/30' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                <span className="truncate">🔧 Manutenção (Trefila 1)</span>
                                                {pendingMaintenanceCount > 0 && (
                                                    <span className="min-w-[20px] text-center px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-black leading-none animate-pulse shrink-0">
                                                        {pendingMaintenanceCount}
                                                    </span>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        {/* Treliça Collapsible */}
                        {(hasPermission('trelicaInProgress') || hasPermission('trelicaPending') || hasPermission('trelicaCompleted') || hasPermission('trelicaReports')) && (
                            <>
                                <button
                                    onClick={() => toggleMenu('trelica')}
                                    className={`sidebar-item ${['trelicaInProgress', 'trelicaPending', 'trelicaCompleted', 'trelicaReports'].includes(page) ? 'active' : ''} justify-between group`}
                                    title={isCollapsed ? 'Produção – Treliça' : ''}
                                >
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className="sidebar-item-icon shrink-0">
                                            <CogIcon className="w-full h-full" />
                                        </div>
                                        {!isCollapsed && <span className="sidebar-item-label whitespace-nowrap">Produção – Treliça</span>}
                                    </div>
                                    {!isCollapsed && (
                                        <ChevronRightIcon className={`w-3 h-3 text-slate-500 transition-transform duration-200 ${expandedMenus.includes('trelica') ? 'rotate-90' : ''}`} />
                                    )}
                                </button>

                                {!isCollapsed && expandedMenus.includes('trelica') && (
                                    <div className="ml-4 pl-4 border-l border-slate-700/50 flex flex-col gap-0.5 mt-1 mb-2 animate-in slide-in-from-left-2 duration-200">
                                        {hasPermission('trelicaInProgress') && (
                                            <>
                                                <button onClick={() => setPage('trelicaInProgress')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trelicaInProgress' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                    ⚙️ Em Produção (Geral)
                                                </button>
                                                <div className="flex gap-1 px-3 mb-2">
                                                    {(!assignedMachine || assignedMachine === 'Treliça 1') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Treliça 1'); setPage('trelicaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 1</button>
                                                    )}
                                                    {(!assignedMachine || assignedMachine === 'Treliça 2') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Treliça 2'); setPage('trelicaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 2</button>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                        {hasPermission('trelicaPending') && (
                                            <button onClick={() => setPage('trelicaPending')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trelicaPending' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📋 Próximas Produções
                                            </button>
                                        )}
                                        {hasPermission('trelicaCompleted') && (
                                            <button onClick={() => setPage('trelicaCompleted')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trelicaCompleted' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📦 Produções Finalizadas
                                            </button>
                                        )}
                                        {hasPermission('trelicaReports') && (
                                            <button onClick={() => setPage('trelicaReports')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trelicaReports' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📑 Relatórios de Turno
                                            </button>
                                        )}
                                        {(hasPermission('trelicaReports') || hasPermission('trelicaCompleted')) && (
                                            <button onClick={() => setPage('trelicaFinalReport')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'trelicaFinalReport' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📊 Relatório Final Treliça
                                            </button>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        {/* Malha Collapsible */}
                        {(hasPermission('malhaInProgress') || hasPermission('malhaPending') || hasPermission('malhaCompleted') || hasPermission('malhaReports')) && (
                            <>
                                <button
                                    onClick={() => toggleMenu('malha')}
                                    className={`sidebar-item ${['malhaInProgress', 'malhaPending', 'malhaCompleted', 'malhaReports'].includes(page) ? 'active' : ''} justify-between group`}
                                    title={isCollapsed ? 'Produção – Malha' : ''}
                                >
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className="sidebar-item-icon shrink-0">
                                            <CogIcon className="w-full h-full" />
                                        </div>
                                        {!isCollapsed && <span className="sidebar-item-label whitespace-nowrap">Produção – Malha</span>}
                                    </div>
                                    {!isCollapsed && (
                                        <ChevronRightIcon className={`w-3 h-3 text-slate-500 transition-transform duration-200 ${expandedMenus.includes('malha') ? 'rotate-90' : ''}`} />
                                    )}
                                </button>

                                {!isCollapsed && expandedMenus.includes('malha') && (
                                    <div className="ml-4 pl-4 border-l border-slate-700/50 flex flex-col gap-0.5 mt-1 mb-2 animate-in slide-in-from-left-2 duration-200">
                                        {hasPermission('malhaInProgress') && (
                                            <>
                                                <button onClick={() => setPage('malhaInProgress')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'malhaInProgress' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                    ⚙️ Em Produção (Geral)
                                                </button>
                                                <div className="flex gap-1 px-3 mb-2">
                                                    {(!assignedMachine || assignedMachine === 'Malha 1') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Malha 1'); setPage('malhaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 1</button>
                                                    )}
                                                    {(!assignedMachine || assignedMachine === 'Malha 2') && (
                                                        <button onClick={() => { localStorage.setItem('msm_active_machine', 'Malha 2'); setPage('malhaInProgress'); }} className="text-[9px] font-black bg-white/5 hover:bg-indigo-500/20 text-slate-400 hover:text-indigo-400 px-2 py-1 rounded border border-white/5 uppercase transition-all flex-1">Máquina 2</button>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                        {hasPermission('malhaPending') && (
                                            <button onClick={() => setPage('malhaPending')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'malhaPending' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📋 Próximas Produções
                                            </button>
                                        )}
                                        {hasPermission('malhaCompleted') && (
                                            <button onClick={() => setPage('malhaCompleted')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'malhaCompleted' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📦 Produções Finalizadas
                                            </button>
                                        )}
                                        {hasPermission('malhaReports') && (
                                            <button onClick={() => setPage('malhaReports')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'malhaReports' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                📑 Relatórios de Turno
                                            </button>
                                        )}
                                    </div>
                                )}
                            </>
                        )}

                        <MenuItem target="laboratory" label="Laboratório (Drako)" icon={DocumentReportIcon} />
                        <MenuItem target="productsManagement" label="Fichas Técnicas" icon={AdjustmentsIcon} />
                    </div>
                )}

                {/* ESTOQUE */}
                {hasEstoque && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '📦' : '📦 Estoque'}</div>

                        {hasPermission('stock') && (
                            <>
                                {/* Collapsible Matéria-prima */}
                                <button
                                    onClick={() => toggleMenu('stock')}
                                    className={`sidebar-item ${['stock', 'stockAdd', 'stockTransfer'].includes(page) ? 'active' : ''} justify-between group`}
                                    title={isCollapsed ? 'Matéria-prima' : ''}
                                >
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className="sidebar-item-icon shrink-0">
                                            <ArchiveIcon className="w-full h-full" />
                                        </div>
                                        {!isCollapsed && <span className="sidebar-item-label whitespace-nowrap">Matéria-prima</span>}
                                    </div>
                                    {!isCollapsed && (
                                        <ChevronRightIcon className={`w-3 h-3 text-slate-500 transition-transform duration-200 ${expandedMenus.includes('stock') ? 'rotate-90' : ''}`} />
                                    )}
                                </button>

                                {/* Submenu */}
                                {!isCollapsed && expandedMenus.includes('stock') && (
                                    <div className="ml-4 pl-4 border-l border-slate-700/50 flex flex-col gap-0.5 mt-1 mb-2 animate-in slide-in-from-left-2 duration-200">
                                        {hasPermission('stockAdd') && (
                                            <button onClick={() => setPage('stockAdd')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'stockAdd' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                + Conferência
                                            </button>
                                        )}
                                        {hasPermission('stockTransfer') && (
                                            <button onClick={() => setPage('stockTransfer')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'stockTransfer' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                ➡️ Transferência
                                            </button>
                                        )}

                                        {hasPermission('stock') && (
                                            <>
                                                <button onClick={() => setPage('stock')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'stock' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                    ⚙️ Gestão de Lotes
                                                </button>
                                                <button onClick={() => setPage('stockLabels')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'stockLabels' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                                    🏷️ Gerar Etiquetas
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* PESSOAS */}
                {hasPessoas && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '👥' : '👥 Pessoas'}</div>

                        <button
                            onClick={() => toggleMenu('people')}
                            className={`sidebar-item ${['peopleManagement', 'continuousImprovement', 'epiRequests'].includes(page) ? 'active' : ''} ${pendingRequestsCount > 0 ? '!bg-amber-500/20 !border !border-amber-400/80 !text-amber-100 shadow-[0_0_12px_rgba(245,158,11,0.4)]' : ''} justify-between gap-2 group`}
                            title={isCollapsed ? 'Pessoas' : ''}
                        >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <div className={`sidebar-item-icon shrink-0 ${pendingRequestsCount > 0 ? 'text-amber-400 animate-pulse' : ''}`}>
                                    <UserGroupIcon className="w-full h-full" />
                                </div>
                                {!isCollapsed && <span className="sidebar-item-label truncate">Gestão</span>}
                            </div>
                            {!isCollapsed && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                    {pendingRequestsCount > 0 && (
                                        <span className="min-w-[22px] text-center px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-none animate-pulse">
                                            {pendingRequestsCount}
                                        </span>
                                    )}
                                    <ChevronRightIcon className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${pendingRequestsCount > 0 ? 'text-amber-300' : 'text-slate-500'} ${expandedMenus.includes('people') ? 'rotate-90' : ''}`} />
                                </div>
                            )}
                        </button>

                        {!isCollapsed && expandedMenus.includes('people') && (
                            <div className="ml-4 pl-4 border-l border-slate-700/50 flex flex-col gap-0.5 mt-1 mb-2 animate-in slide-in-from-left-2 duration-200">
                                {hasPermission('peopleManagement') && (
                                    <button onClick={() => setPage('peopleManagement')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'peopleManagement' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                        👥 Gestão de Pessoas
                                    </button>
                                )}
                                {hasPermission('continuousImprovement') && (
                                    <button onClick={() => setPage('continuousImprovement')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all ${page === 'continuousImprovement' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                        ✨ Melhoria Contínua
                                    </button>
                                )}
                                {hasPermission('epiRequests') && (
                                    <button onClick={() => setPage('epiRequests')} className={`text-left text-[12px] font-medium py-1.5 px-3 rounded-md transition-all flex items-center justify-between gap-2 ${page === 'epiRequests' ? 'text-[#00E5FF] bg-white/5' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}>
                                        <span className="truncate">🦺🔧 Requisições (EPI/Peças)</span>
                                        {pendingRequestsCount > 0 && (
                                            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none animate-pulse shrink-0">
                                                {pendingRequestsCount}
                                            </span>
                                        )}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* GESTÃO */}
                {hasGestao && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '🧰' : '🧰 Gestão'}</div>
                        <MenuItem target="qualitySgq" label="ISO 9001 / SGQ" icon={ClipboardListIcon} />
                        <MenuItem target="statisticalControl" label="Controle Estatístico" icon={ChartBarIcon} />
                        <MenuItem target="documents" label="Documentos" icon={DocumentTextIcon} />
                        <MenuItem target="partsManager" label="Peças" icon={WrenchScrewdriverIcon} />
                    </div>
                )}


                {/* SISTEMA */}
                {(hasPermission('userManagement') || hasPermission('gaugesManager') || hasPermission('downtimeConfigs')) && (
                    <div className="sidebar-category">
                        <div className="sidebar-category-title">{isCollapsed ? '⚙️' : '⚙️ Sistema'}</div>
                        <MenuItem target="userManagement" label="Usuários" icon={UserGroupIcon} />
                        <MenuItem target="gaugesManager" label="Bitolas" icon={AdjustmentsIcon} />
                        <MenuItem target="downtimeConfigs" label="Paradas" icon={AdjustmentsIcon} />

                    </div>
                )}
            </div>

            {/* Logout Button */}
            <div className="sidebar-footer p-4 border-t border-white/10">
                <button
                    onClick={() => {
                        if (onLogout && confirm('Deseja realmente sair e voltar para a tela de login?')) {
                            onLogout();
                        }
                    }}
                    className="flex items-center gap-3 w-full p-3 rounded-xl text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all duration-200 group"
                    title={isCollapsed ? 'Sair' : ''}
                >
                    <div className="sidebar-item-icon shrink-0">
                        <LogoutIcon className="w-full h-full group-hover:scale-110 transition-transform" />
                    </div>
                    {!isCollapsed && <span className="font-bold text-sm uppercase tracking-wider">Sair do Sistema</span>}
                </button>
            </div>
        </aside>
    );
};

export default Sidebar;
