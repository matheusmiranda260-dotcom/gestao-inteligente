import React, { useState, useEffect, useMemo, useRef } from 'react';
import type { Page, User } from '../types';
import MeasuringEquipmentPanel from './MeasuringEquipmentPanel';
import {
    MeasuringEquipmentItem,
    getCalibrationAlertsSummary,
    loadMeasuringEquipment,
} from '../services/measuringEquipmentService';
import {
    SGQ_CATEGORIES,
    SGQ_CATEGORY_COLOR_PRESETS,
    SgqCategory,
    SgqCategoryMeta,
    SgqDocumentItem,
    SgqAttachment,
    loadSgqCategories,
    saveSgqCategories,
    loadSgqDocuments,
    saveSgqDocuments,
    uploadSgqAttachment,
    deleteSgqStorageFile,
    getSgqFileUrl,
    formatSgqCode,
    formatFileSize,
    formatDateBR,
} from '../services/sgqService';
import {
    PlusIcon,
    SearchIcon,
    TrashIcon,
    PrinterIcon,
    DocumentTextIcon,
    DownloadIcon,
    PencilIcon,
    XIcon,
    CheckCircleIcon,
    ExclamationIcon,
} from './icons';

const PaperclipIcon = ({ className }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="m18.375 12.739-7.693 7.693a4.5 4.5 0 0 1-6.364-6.364l10.94-10.94A3 3 0 1 1 19.5 7.372L8.552 18.32m.009-.01-.01.01m5.699-9.941-7.81 7.81a1.5 1.5 0 0 0 2.112 2.13" />
    </svg>
);

interface QualitySGQManagerProps {
    setPage: (page: Page) => void;
    currentUser: User | null;
}

const getFileBadge = (fileName: string) => {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (ext === 'pdf') return { label: 'PDF', cls: 'bg-red-100 text-red-700 border-red-200' };
    if (ext === 'doc' || ext === 'docx') return { label: ext.toUpperCase(), cls: 'bg-blue-100 text-blue-700 border-blue-200' };
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { label: ext.toUpperCase(), cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' };
    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return { label: 'IMG', cls: 'bg-purple-100 text-purple-700 border-purple-200' };
    return { label: ext ? ext.toUpperCase() : 'ARQ', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
};

const QualitySGQManager: React.FC<QualitySGQManagerProps> = ({ currentUser }) => {
    const [activeTab, setActiveTab] = useState<'docs' | 'dsgq011'>(() => {
        try {
            const req = sessionStorage.getItem('msm_sgq_open_tab');
            if (req === 'dsgq011') {
                sessionStorage.removeItem('msm_sgq_open_tab');
                return 'dsgq011';
            }
        } catch {}
        return 'docs';
    });
    const [equipments, setEquipments] = useState<MeasuringEquipmentItem[]>([]);
    const [categories, setCategories] = useState<SgqCategoryMeta[]>(SGQ_CATEGORIES);
    const [documents, setDocuments] = useState<SgqDocumentItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Nova Categoria modal state
    const [isCatModalOpen, setIsCatModalOpen] = useState(false);
    const [newCatCode, setNewCatCode] = useState('');
    const [newCatTitle, setNewCatTitle] = useState('');
    const [newCatDesc, setNewCatDesc] = useState('');
    const [newCatColorId, setNewCatColorId] = useState(SGQ_CATEGORY_COLOR_PRESETS[0].id);

    // Filters
    const [categoryFilter, setCategoryFilter] = useState<'ALL' | SgqCategory>('ALL');
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'ATTACHED' | 'PENDING' | 'ALERT'>('ALL');
    const [searchTerm, setSearchTerm] = useState('');

    // Quick attach state (com modal obrigatório de Revisão + Data)
    const [uploadingDocId, setUploadingDocId] = useState<string | null>(null);
    const quickFileInputRef = useRef<HTMLInputElement>(null);
    const pendingUploadDocRef = useRef<SgqDocumentItem | null>(null);
    const [attachReviewModal, setAttachReviewModal] = useState<{
        doc: SgqDocumentItem;
        files: File[];
        isNewRevision: boolean;
        revision: string;
        date: string;
    } | null>(null);

    // Modal rápido de Observação & Alerta por item
    const [alertModal, setAlertModal] = useState<{
        doc: SgqDocumentItem;
        notes: string;
        alertActive: boolean;
    } | null>(null);

    // Add / Edit modal state
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingDoc, setEditingDoc] = useState<SgqDocumentItem | null>(null);
    const [formCategory, setFormCategory] = useState<SgqCategory>('DSGQ');
    const [formNumber, setFormNumber] = useState<number>(1);
    const [formCode, setFormCode] = useState('');
    const [formTitle, setFormTitle] = useState('');
    const [formRevision, setFormRevision] = useState('');
    const [formUpdatedAt, setFormUpdatedAt] = useState('');
    const [formNotes, setFormNotes] = useState('');
    const [formFiles, setFormFiles] = useState<File[]>([]);
    const [formSaving, setFormSaving] = useState(false);

    // Toast feedback
    const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const showToast = (type: 'success' | 'error', text: string) => {
        setToast({ type, text });
        setTimeout(() => setToast(null), 3500);
    };

    useEffect(() => {
        let mounted = true;
        (async () => {
            setLoading(true);
            const [items, eqps, cats] = await Promise.all([
                loadSgqDocuments(),
                loadMeasuringEquipment(),
                loadSgqCategories(),
            ]);
            if (mounted) {
                setDocuments(items);
                setEquipments(eqps);
                setCategories(cats);
                setLoading(false);
            }
        })();
        return () => {
            mounted = false;
        };
    }, []);

    const handleCreateCategory = async (e: React.FormEvent) => {
        e.preventDefault();
        const code = newCatCode.trim().toUpperCase().replace(/\s+/g, '');
        const title = newCatTitle.trim();
        if (!code || !title) {
            showToast('error', 'Informe a sigla (ex: MSGQ) e o nome da categoria.');
            return;
        }
        if (categories.some(c => c.id.toUpperCase() === code)) {
            showToast('error', `A categoria "${code}" já existe.`);
            return;
        }
        const preset = SGQ_CATEGORY_COLOR_PRESETS.find(p => p.id === newCatColorId) || SGQ_CATEGORY_COLOR_PRESETS[0];
        const created: SgqCategoryMeta = {
            id: code,
            shortLabel: code,
            fullTitle: `${code} — ${title}`,
            description: newCatDesc.trim() || `Documentos da categoria ${code} (ISO 9001)`,
            badgeBg: preset.badgeBg,
            badgeText: preset.badgeText,
            borderAccent: preset.borderAccent,
            isCustom: true,
        };
        const nextCats = [...categories, created];
        setCategories(nextCats);
        await saveSgqCategories(nextCats);
        setCategoryFilter(created.id);
        setIsCatModalOpen(false);
        setNewCatCode('');
        setNewCatTitle('');
        setNewCatDesc('');
        showToast('success', `Categoria "${code}" criada! Agora você já pode adicionar documentos nela.`);
    };

    const handleDeleteCategory = async (cat: SgqCategoryMeta) => {
        if (!cat.isCustom) return;
        const count = documents.filter(d => d.category === cat.id).length;
        if (count > 0) {
            showToast('error', `Exclua ou mova os ${count} documento(s) de ${cat.shortLabel} antes de remover a categoria.`);
            return;
        }
        if (!window.confirm(`Remover a categoria "${cat.shortLabel} — ${cat.fullTitle}"?`)) return;
        const nextCats = categories.filter(c => c.id !== cat.id);
        setCategories(nextCats);
        await saveSgqCategories(nextCats);
        if (categoryFilter === cat.id) setCategoryFilter('ALL');
        showToast('success', `Categoria "${cat.shortLabel}" removida.`);
    };

    const persistDocuments = async (next: SgqDocumentItem[]) => {
        setDocuments(next);
        setSaving(true);
        try {
            await saveSgqDocuments(next);
        } finally {
            setSaving(false);
        }
    };

    const calSummary = useMemo(() => getCalibrationAlertsSummary(equipments), [equipments]);

    // Stats
    const stats = useMemo(() => {
        const total = documents.length;
        const withFiles = documents.filter(d => d.attachments.length > 0).length;
        const pending = total - withFiles;
        const alerts = documents.filter(d => d.alertActive).length;
        const totalFiles = documents.reduce((sum, d) => sum + d.attachments.length, 0);
        const pct = total > 0 ? Math.round((withFiles / total) * 100) : 0;
        return { total, withFiles, pending, alerts, totalFiles, pct };
    }, [documents]);

    // Filtered list
    const filteredDocs = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return documents.filter(doc => {
            if (categoryFilter !== 'ALL' && doc.category !== categoryFilter) return false;
            if (statusFilter === 'ATTACHED' && doc.attachments.length === 0) return false;
            if (statusFilter === 'PENDING' && doc.attachments.length > 0) return false;
            if (statusFilter === 'ALERT' && !doc.alertActive) return false;
            if (q) {
                const inCode = doc.code.toLowerCase().includes(q);
                const inTitle = doc.title.toLowerCase().includes(q);
                const inNotes = (doc.notes || '').toLowerCase().includes(q);
                const inFiles = doc.attachments.some(a => a.name.toLowerCase().includes(q));
                if (!inCode && !inTitle && !inNotes && !inFiles) return false;
            }
            return true;
        });
    }, [documents, categoryFilter, statusFilter, searchTerm]);

    // Group by category preserving category order and item number order
    const groupedDocs = useMemo(() => {
        return categories.map(cat => ({
            meta: cat,
            items: filteredDocs
                .filter(d => d.category === cat.id)
                .sort((a, b) => a.number - b.number),
        })).filter(g => g.items.length > 0 || categoryFilter === g.meta.id || (categoryFilter === 'ALL' && g.meta.isCustom && !searchTerm.trim() && statusFilter === 'ALL'));
    }, [categories, filteredDocs, categoryFilter, searchTerm, statusFilter]);

    // Compute next number for a category
    const getNextNumber = (cat: SgqCategory): number => {
        const nums = documents.filter(d => d.category === cat).map(d => d.number);
        return nums.length > 0 ? Math.max(...nums) + 1 : 1;
    };

    const openAddModal = (defaultCat?: SgqCategory) => {
        const cat = defaultCat || (categoryFilter !== 'ALL' ? categoryFilter : 'DSGQ');
        const nextNum = getNextNumber(cat);
        setEditingDoc(null);
        setFormCategory(cat);
        setFormNumber(nextNum);
        setFormCode(formatSgqCode(cat, nextNum));
        setFormTitle('');
        setFormRevision('00');
        setFormUpdatedAt(new Date().toISOString().slice(0, 10));
        setFormNotes('');
        setFormFiles([]);
        setIsModalOpen(true);
    };

    const openEditModal = (doc: SgqDocumentItem) => {
        setEditingDoc(doc);
        setFormCategory(doc.category);
        setFormNumber(doc.number);
        setFormCode(doc.code);
        setFormTitle(doc.title);
        setFormRevision(doc.revision || '');
        setFormUpdatedAt(doc.updatedAt || '');
        setFormNotes(doc.notes || '');
        setFormFiles([]);
        setIsModalOpen(true);
    };

    const handleCategoryChangeInModal = (cat: SgqCategory) => {
        setFormCategory(cat);
        if (!editingDoc) {
            const nextNum = getNextNumber(cat);
            setFormNumber(nextNum);
            setFormCode(formatSgqCode(cat, nextNum));
        }
    };

    const handleNumberChangeInModal = (val: number) => {
        const num = Number.isFinite(val) && val > 0 ? val : 1;
        setFormNumber(num);
        if (!editingDoc) {
            setFormCode(formatSgqCode(formCategory, num));
        }
    };

    const handleSaveModal = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!formTitle.trim()) {
            showToast('error', 'Informe o nome do documento.');
            return;
        }
        if (formFiles.length > 0 && (!formRevision.trim() || !formUpdatedAt)) {
            showToast('error', 'Ao anexar um arquivo, informe obrigatoriamente a Revisão e a Data.');
            return;
        }

        setFormSaving(true);
        try {
            const code = formCode.trim() || formatSgqCode(formCategory, formNumber);
            const uploadedAttachments: SgqAttachment[] = [];

            for (const file of formFiles) {
                const att = await uploadSgqAttachment(code, file, currentUser?.username);
                uploadedAttachments.push(att);
            }

            if (editingDoc) {
                const updated: SgqDocumentItem = {
                    ...editingDoc,
                    category: formCategory,
                    number: formNumber,
                    code,
                    title: formTitle.trim().toUpperCase(),
                    revision: formRevision.trim(),
                    updatedAt: formUpdatedAt,
                    notes: formNotes.trim() || undefined,
                    highlight: formTitle.trim() === '???',
                    attachments: [...editingDoc.attachments, ...uploadedAttachments],
                };
                const next = documents.map(d => (d.id === editingDoc.id ? updated : d));
                await persistDocuments(next);
                showToast('success', `${code} atualizado com sucesso.`);
            } else {
                const created: SgqDocumentItem = {
                    id: `${formCategory.toLowerCase()}-${Date.now()}`,
                    category: formCategory,
                    number: formNumber,
                    code,
                    title: formTitle.trim().toUpperCase(),
                    revision: formRevision.trim(),
                    updatedAt: formUpdatedAt,
                    notes: formNotes.trim() || undefined,
                    attachments: uploadedAttachments,
                };
                await persistDocuments([...documents, created]);
                showToast('success', `${code} adicionado à lista mestra.`);
            }

            setIsModalOpen(false);
        } catch (err: any) {
            console.error('[SGQ] Erro ao salvar documento:', err);
            showToast('error', err?.message || 'Erro ao salvar documento.');
        } finally {
            setFormSaving(false);
        }
    };

    const handleDeleteDocument = async (doc: SgqDocumentItem) => {
        const msg = doc.attachments.length > 0
            ? `Excluir "${doc.code} — ${doc.title}" e seus ${doc.attachments.length} arquivo(s) anexado(s)?`
            : `Excluir "${doc.code} — ${doc.title}" da lista?`;
        if (!window.confirm(msg)) return;

        for (const att of doc.attachments) {
            await deleteSgqStorageFile(att.storagePath);
        }
        const next = documents.filter(d => d.id !== doc.id);
        await persistDocuments(next);
        showToast('success', `${doc.code} excluído.`);
    };

    const triggerQuickAttach = (doc: SgqDocumentItem) => {
        pendingUploadDocRef.current = doc;
        if (quickFileInputRef.current) {
            quickFileInputRef.current.value = '';
            quickFileInputRef.current.click();
        }
    };

    const computeNextRevision = (rev?: string): string => {
        const n = parseInt((rev || '').replace(/\D/g, ''), 10);
        if (!Number.isFinite(n)) return '00';
        return String(n + 1).padStart(2, '0');
    };

    const handleQuickFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files: File[] = e.target.files ? (Array.from(e.target.files) as File[]) : [];
        const targetDoc = pendingUploadDocRef.current;
        if (!targetDoc || files.length === 0) return;

        const hasExisting = targetDoc.attachments.length > 0;
        const today = new Date().toISOString().slice(0, 10);
        setAttachReviewModal({
            doc: targetDoc,
            files,
            isNewRevision: hasExisting,
            revision: hasExisting ? computeNextRevision(targetDoc.revision) : (targetDoc.revision || '00'),
            date: today,
        });
        pendingUploadDocRef.current = null;
    };

    const handleConfirmAttachWithRevision = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!attachReviewModal) return;
        const { doc, files, revision, date } = attachReviewModal;
        if (!revision.trim() || !date) {
            showToast('error', 'Informe obrigatoriamente a Revisão e a Data para anexar o arquivo.');
            return;
        }

        setUploadingDocId(doc.id);
        setAttachReviewModal(null);
        try {
            const newAttachments: SgqAttachment[] = [];
            for (const file of files) {
                const att = await uploadSgqAttachment(doc.code, file, currentUser?.username);
                newAttachments.push(att);
            }

            const next = documents.map(d =>
                d.id === doc.id
                    ? {
                        ...d,
                        revision: revision.trim(),
                        updatedAt: date,
                        attachments: [...d.attachments, ...newAttachments],
                    }
                    : d
            );
            await persistDocuments(next);
            showToast('success', `${newAttachments.length} arquivo(s) anexado(s) em ${doc.code} (Rev. ${revision.trim()} • ${formatDateBR(date)}).`);
        } catch (err: any) {
            console.error('[SGQ] Erro no upload rápido:', err);
            showToast('error', err?.message || 'Erro ao anexar arquivo.');
        } finally {
            setUploadingDocId(null);
        }
    };

    const handleSaveAlertNote = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!alertModal) return;
        const { doc, notes, alertActive } = alertModal;
        const cleanNotes = notes.trim();
        if (alertActive && !cleanNotes) {
            showToast('error', 'Escreva a observação do que está faltando ou precisa ajustar para ativar o alerta.');
            return;
        }
        const next = documents.map(d =>
            d.id === doc.id
                ? {
                    ...d,
                    notes: cleanNotes || undefined,
                    alertActive: alertActive && Boolean(cleanNotes),
                }
                : d
        );
        await persistDocuments(next);
        setAlertModal(null);
        showToast(
            'success',
            alertActive ? `🚨 Alerta ativado em ${doc.code}!` : `📝 Observação salva em ${doc.code}.`
        );
    };

    const handleResolveAlertQuick = async (doc: SgqDocumentItem) => {
        const next = documents.map(d =>
            d.id === doc.id ? { ...d, alertActive: false } : d
        );
        await persistDocuments(next);
        showToast('success', `✅ Alerta de ${doc.code} resolvido!`);
    };

    const handleRemoveAttachment = async (doc: SgqDocumentItem, att: SgqAttachment) => {
        if (!window.confirm(`Remover o arquivo "${att.name}" de ${doc.code}?`)) return;
        await deleteSgqStorageFile(att.storagePath);
        const next = documents.map(d =>
            d.id === doc.id
                ? { ...d, attachments: d.attachments.filter(a => a.id !== att.id) }
                : d
        );
        await persistDocuments(next);
        showToast('success', 'Anexo removido.');
    };

    const handlePrintMasterList = () => {
        const win = window.open('', '_blank', 'width=1000,height=800');
        if (!win) return;

        const nowStr = new Date().toLocaleDateString('pt-BR');
        const sectionsHtml = categories.map(cat => {
            const rows = documents
                .filter(d => d.category === cat.id)
                .sort((a, b) => a.number - b.number);
            if (rows.length === 0) return '';

            const rowsHtml = rows.map(r => {
                const filesText = r.attachments.length > 0
                    ? r.attachments.map(a => a.name).join('<br/>')
                    : '<span style="color:#94a3b8">Pendente</span>';
                return `
                    <tr>
                        <td style="text-align:center;font-weight:700;width:85px;">${r.code}</td>
                        <td style="font-weight:600;">${r.title}</td>
                        <td style="font-size:11px;">${filesText}</td>
                        <td style="text-align:center;width:60px;">${r.revision || '—'}</td>
                        <td style="text-align:center;width:95px;">${formatDateBR(r.updatedAt)}</td>
                    </tr>
                `;
            }).join('');

            return `
                <h2 style="margin:18px 0 6px;font-size:13px;background:#0F3F5C;color:#fff;padding:6px 10px;border-radius:4px;">
                    ${cat.fullTitle} (${rows.length})
                </h2>
                <table>
                    <thead>
                        <tr>
                            <th>Código</th>
                            <th>Documento</th>
                            <th>Arquivo(s) Anexado(s)</th>
                            <th>Rev.</th>
                            <th>Atualização</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            `;
        }).join('');

        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Lista Mestra ISO 9001 — Grupo Ita Aços</title>
                <style>
                    body { font-family: Arial, sans-serif; color: #1e293b; margin: 20px; font-size: 12px; }
                    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0F3F5C; padding-bottom: 10px; margin-bottom: 14px; }
                    .header h1 { margin: 0; font-size: 18px; color: #0F3F5C; }
                    .header p { margin: 2px 0 0; font-size: 12px; color: #475569; }
                    .meta { text-align: right; font-size: 11px; color: #475569; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
                    th, td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; vertical-align: top; }
                    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #334155; }
                    @media print { body { margin: 10mm; } }
                </style>
            </head>
            <body>
                <div class="header">
                    <div>
                        <h1>GRUPO ITA AÇOS — LISTA MESTRA SGQ (ISO 9001)</h1>
                        <p>Escopo: CA-60 Série Fina e Média — Sistema de Gestão da Qualidade</p>
                    </div>
                    <div class="meta">
                        <div><strong>Emissão:</strong> ${nowStr}</div>
                        <div><strong>Total:</strong> ${stats.total} documentos (${stats.withFiles} anexados / ${stats.pending} pendentes)</div>
                    </div>
                </div>
                ${sectionsHtml}
                <script>window.onload = () => { window.print(); };</script>
            </body>
            </html>
        `);
        win.document.close();
    };

    return (
        <div className="min-h-screen bg-[#F8FAFC] pb-16">
            {/* Hidden global file input for quick attach */}
            <input
                ref={quickFileInputRef}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.txt"
                className="hidden"
                onChange={handleQuickFileSelected}
            />

            {/* Toast Notification */}
            {toast && (
                <div
                    className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-center gap-2 border ${
                        toast.type === 'success'
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-red-600 text-white border-red-700'
                    }`}
                >
                    {toast.type === 'success' ? (
                        <CheckCircleIcon className="h-5 w-5" />
                    ) : (
                        <ExclamationIcon className="h-5 w-5" />
                    )}
                    <span>{toast.text}</span>
                </div>
            )}

            {/* Header */}
            <header className="bg-gradient-to-r from-[#0F3F5C] to-[#1a557a] text-white px-4 sm:px-6 py-5 shadow-md">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-200 mb-1">
                            <span>ISO 9001</span>
                            <span>•</span>
                            <span>CA-60 Série Fina e Média</span>
                            {saving && <span className="ml-2 bg-white/20 px-2 py-0.5 rounded-full text-[10px]">Salvando...</span>}
                        </div>
                        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                            Sistema de Gestão da Qualidade (SGQ)
                        </h1>
                        <p className="text-xs sm:text-sm text-sky-100/90 mt-0.5">
                            Lista Mestra de Procedimentos, Instruções, Documentos e Manuais Técnicos
                        </p>
                    </div>
                    {activeTab === 'docs' && (
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                onClick={handlePrintMasterList}
                                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold flex items-center gap-2 transition"
                            >
                                <PrinterIcon className="h-4 w-4" />
                                <span>Imprimir Lista</span>
                            </button>
                            <button
                                onClick={() => openAddModal()}
                                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold shadow-md flex items-center gap-2 transition"
                            >
                                <PlusIcon className="h-4 w-4" />
                                <span>Novo Documento</span>
                            </button>
                        </div>
                    )}
                </div>
            </header>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
                {/* Abas Principais ISO 9001 / SGQ */}
                <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm w-fit">
                    <button
                        type="button"
                        onClick={() => setActiveTab('docs')}
                        className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition cursor-pointer flex items-center gap-2 ${
                            activeTab === 'docs'
                                ? 'bg-[#0F3F5C] text-white shadow-sm'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <span>📋 Lista Mestra SGQ</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/15">
                            {stats.total}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('dsgq011')}
                        className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition cursor-pointer flex items-center gap-2 ${
                            activeTab === 'dsgq011'
                                ? 'bg-[#0F3F5C] text-white shadow-sm'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <span>📏 Equipamentos de Medição (DSGQ 011)</span>
                        {calSummary.totalAlerts > 0 ? (
                            <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black animate-pulse ${
                                    calSummary.expiredCount + calSummary.unfitCount > 0
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-amber-400 text-slate-950'
                                }`}
                            >
                                {calSummary.expiredCount + calSummary.unfitCount > 0 ? '🚨' : '⚠️'} {calSummary.totalAlerts}
                            </span>
                        ) : (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/15">
                                {calSummary.total}
                            </span>
                        )}
                    </button>
                </div>

                {activeTab === 'dsgq011' ? (
                    <MeasuringEquipmentPanel
                        currentUser={currentUser}
                        onItemsChanged={setEquipments}
                        showToast={showToast}
                    />
                ) : (
                    <>
                        {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-slate-500 uppercase">Total na Lista</div>
                        <div className="text-2xl font-extrabold text-slate-800 mt-1">{stats.total}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{stats.totalFiles} arquivo(s) anexado(s)</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-emerald-700 uppercase">Com Arquivo</div>
                        <div className="text-2xl font-extrabold text-emerald-600 mt-1">{stats.withFiles}</div>
                        <div className="text-[11px] text-emerald-600/80 mt-0.5">Prontos para auditoria</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-amber-700 uppercase">Pendentes de Anexo</div>
                        <div className="text-2xl font-extrabold text-amber-600 mt-1">{stats.pending}</div>
                        <div className="text-[11px] text-amber-600/80 mt-0.5">Aguardando envio do arquivo</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase">
                            <span>Progresso SGQ</span>
                            <span className="text-[#0F3F5C] font-extrabold">{stats.pct}%</span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden mt-3">
                            <div
                                className="h-full bg-gradient-to-r from-[#0F3F5C] to-emerald-500 transition-all duration-500"
                                style={{ width: `${stats.pct}%` }}
                            />
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1.5">
                            {stats.withFiles} de {stats.total} itens documentados
                        </div>
                    </div>
                </div>

                {/* Filters Bar */}
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-sm space-y-3">
                    <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
                        {/* Search */}
                        <div className="relative flex-1 max-w-md">
                            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                placeholder="Buscar por código (DSGQ 008), título ou arquivo..."
                                className="w-full pl-9 pr-8 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                            />
                            {searchTerm && (
                                <button
                                    onClick={() => setSearchTerm('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <XIcon className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        {/* Status pills */}
                        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl self-start">
                            {([
                                { id: 'ALL', label: `Todos (${stats.total})` },
                                { id: 'ATTACHED', label: `Anexados (${stats.withFiles})` },
                                { id: 'PENDING', label: `Pendentes (${stats.pending})` },
                                { id: 'ALERT', label: `🚨 Com Alerta (${stats.alerts})` },
                            ] as const).map(tab => (
                                <button
                                    key={tab.id}
                                    onClick={() => setStatusFilter(tab.id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                        statusFilter === tab.id
                                            ? tab.id === 'ALERT'
                                                ? 'bg-rose-600 text-white shadow-sm'
                                                : 'bg-white text-[#0F3F5C] shadow-sm'
                                            : tab.id === 'ALERT' && stats.alerts > 0
                                                ? 'bg-rose-100 text-rose-700 animate-pulse'
                                                : 'text-slate-600 hover:text-slate-800'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Category Tabs */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                        <button
                            onClick={() => setCategoryFilter('ALL')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                                categoryFilter === 'ALL'
                                    ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                        >
                            Todas Categorias ({documents.length})
                        </button>
                        {categories.map(cat => {
                            const count = documents.filter(d => d.category === cat.id).length;
                            const attached = documents.filter(d => d.category === cat.id && d.attachments.length > 0).length;
                            const active = categoryFilter === cat.id;
                            return (
                                <button
                                    key={cat.id}
                                    onClick={() => setCategoryFilter(cat.id)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border flex items-center gap-1.5 ${
                                        active
                                            ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    <span>{cat.shortLabel}</span>
                                    <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                                            active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                        }`}
                                    >
                                        {attached}/{count}
                                    </span>
                                </button>
                            );
                        })}
                        <button
                            type="button"
                            onClick={() => setIsCatModalOpen(true)}
                            className="px-3 py-1.5 rounded-xl text-xs font-extrabold transition border border-dashed border-[#0F3F5C]/50 bg-sky-50 hover:bg-sky-100 text-[#0F3F5C] flex items-center gap-1 cursor-pointer"
                            title="Criar nova categoria de documento SGQ (ex: MSGQ, POP, FISPQ)"
                        >
                            <PlusIcon className="h-3.5 w-3.5" />
                            <span>Nova Categoria</span>
                        </button>
                    </div>
                </div>

                {/* Loading */}
                {loading ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                        Carregando documentos do SGQ...
                    </div>
                ) : groupedDocs.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
                        <DocumentTextIcon className="h-12 w-12 text-slate-300 mx-auto mb-3" />
                        <p className="text-slate-600 font-semibold">Nenhum documento encontrado com os filtros atuais.</p>
                        <button
                            onClick={() => {
                                setCategoryFilter('ALL');
                                setStatusFilter('ALL');
                                setSearchTerm('');
                            }}
                            className="mt-3 text-sm font-bold text-[#0F3F5C] hover:underline"
                        >
                            Limpar filtros
                        </button>
                    </div>
                ) : (
                    <div className="space-y-6">
                        {groupedDocs.map(({ meta, items }) => {
                            const catAttached = items.filter(i => i.attachments.length > 0).length;
                            return (
                                <section
                                    key={meta.id}
                                    className={`bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden border-l-4 ${meta.borderAccent}`}
                                >
                                    {/* Section Header */}
                                    <div className="px-4 sm:px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className={`px-2 py-0.5 rounded-md text-xs font-extrabold ${meta.badgeBg} ${meta.badgeText}`}>
                                                    {meta.shortLabel}
                                                </span>
                                                <h2 className="text-sm sm:text-base font-extrabold text-slate-800">
                                                    {meta.fullTitle.replace(`${meta.shortLabel} — `, '')}
                                                </h2>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-0.5">{meta.description}</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                                                {catAttached} / {items.length} anexados
                                            </span>
                                            <button
                                                onClick={() => openAddModal(meta.id)}
                                                className="px-2.5 py-1 rounded-lg bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-xs font-bold flex items-center gap-1 transition"
                                            >
                                                <PlusIcon className="h-3.5 w-3.5" />
                                                <span>Adicionar</span>
                                            </button>
                                            {meta.isCustom && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteCategory(meta)}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                                    title={`Excluir categoria ${meta.shortLabel}`}
                                                >
                                                    <TrashIcon className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Table (Desktop) / Stacked Cards (Mobile) */}
                                    {items.length === 0 ? (
                                        <div className="p-6 text-center text-sm text-slate-400">
                                            Nenhum item nesta categoria.
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-slate-100">
                                            {items.map(doc => {
                                                const isUploading = uploadingDocId === doc.id;
                                                const hasFiles = doc.attachments.length > 0;
                                                return (
                                                    <div
                                                        key={doc.id}
                                                        className={`p-3.5 sm:px-5 sm:py-3.5 transition hover:bg-slate-50/80 ${
                                                            doc.alertActive
                                                                ? 'bg-rose-50/80 hover:bg-rose-50 border-l-4 border-l-rose-500'
                                                                : doc.highlight
                                                                    ? 'bg-yellow-50/90 hover:bg-yellow-50'
                                                                    : ''
                                                        }`}
                                                    >
                                                        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                                                            {/* Left: Code + Title */}
                                                            <div className="flex items-start gap-3 lg:w-[34%] min-w-0">
                                                                <span className="shrink-0 w-7 h-7 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 font-bold text-xs flex items-center justify-center">
                                                                    {doc.number}
                                                                </span>
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <span className="text-xs font-extrabold text-[#0F3F5C] bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                                                                            {doc.code}
                                                                        </span>
                                                                        {doc.revision && (
                                                                            <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                                                                Rev. {doc.revision}
                                                                            </span>
                                                                        )}
                                                                        {doc.updatedAt && (
                                                                            <span className="text-[11px] text-slate-500">
                                                                                {formatDateBR(doc.updatedAt)}
                                                                            </span>
                                                                        )}
                                                                        {doc.alertActive && (
                                                                            <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase tracking-wide animate-pulse">
                                                                                🚨 Pendência / Ajuste
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="font-bold text-sm text-slate-800 mt-1 break-words">
                                                                        {doc.title}
                                                                    </div>
                                                                    {doc.notes && (
                                                                        <div
                                                                            className={`mt-1.5 px-2.5 py-1.5 rounded-lg text-xs flex items-start justify-between gap-2 ${
                                                                                doc.alertActive
                                                                                    ? 'bg-rose-100/90 border border-rose-300 text-rose-900 font-bold'
                                                                                    : 'bg-amber-50 border border-amber-200 text-amber-900 font-semibold'
                                                                            }`}
                                                                        >
                                                                            <span className="break-words">
                                                                                {doc.alertActive ? '⚠️ ' : '📝 '}
                                                                                {doc.notes}
                                                                            </span>
                                                                            {doc.alertActive && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleResolveAlertQuick(doc)}
                                                                                    className="shrink-0 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer"
                                                                                    title="Marcar pendência como resolvida"
                                                                                >
                                                                                    ✓ Resolver
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Middle: Attachments */}
                                                            <div className="flex-1 min-w-0">
                                                                {hasFiles ? (
                                                                    <div className="flex flex-col gap-1.5">
                                                                        {doc.attachments.map(att => {
                                                                            const badge = getFileBadge(att.name);
                                                                            const fileUrl = getSgqFileUrl(att);
                                                                            return (
                                                                                <div
                                                                                    key={att.id}
                                                                                    className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5"
                                                                                >
                                                                                    <a
                                                                                        href={fileUrl}
                                                                                        target="_blank"
                                                                                        rel="noopener noreferrer"
                                                                                        className="flex items-center gap-2 min-w-0 flex-1 group"
                                                                                        title={`Abrir / Baixar ${att.name}`}
                                                                                    >
                                                                                        <span className={`shrink-0 px-1.5 py-0.5 text-[10px] font-extrabold rounded border ${badge.cls}`}>
                                                                                            {badge.label}
                                                                                        </span>
                                                                                        <span className="text-xs font-semibold text-slate-700 group-hover:text-[#0F3F5C] group-hover:underline truncate">
                                                                                            {att.name}
                                                                                        </span>
                                                                                        {att.size ? (
                                                                                            <span className="shrink-0 text-[10px] text-slate-400 hidden sm:inline">
                                                                                                ({formatFileSize(att.size)})
                                                                                            </span>
                                                                                        ) : null}
                                                                                    </a>
                                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                                        <a
                                                                                            href={fileUrl}
                                                                                            target="_blank"
                                                                                            rel="noopener noreferrer"
                                                                                            download={att.name}
                                                                                            className="p-1 text-slate-500 hover:text-[#0F3F5C] hover:bg-white rounded-lg transition"
                                                                                            title="Baixar arquivo"
                                                                                        >
                                                                                            <DownloadIcon className="h-3.5 w-3.5" />
                                                                                        </a>
                                                                                        <button
                                                                                            onClick={() => handleRemoveAttachment(doc, att)}
                                                                                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                                                                                            title="Remover anexo"
                                                                                        >
                                                                                            <XIcon className="h-3.5 w-3.5" />
                                                                                        </button>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                ) : (
                                                                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded-lg">
                                                                        <ExclamationIcon className="h-3.5 w-3.5" />
                                                                        <span>Sem arquivo anexado</span>
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Right: Row Actions */}
                                                            <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-center">
                                                                <button
                                                                    onClick={() => triggerQuickAttach(doc)}
                                                                    disabled={isUploading}
                                                                    className="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#0F3F5C] border border-sky-200 text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50"
                                                                    title="Anexar um ou mais arquivos (PDF, Word, Excel, Imagem)"
                                                                >
                                                                    <PaperclipIcon className="h-3.5 w-3.5" />
                                                                    <span>{isUploading ? 'Enviando...' : 'Anexar'}</span>
                                                                </button>
                                                                <button
                                                                    onClick={() => openEditModal(doc)}
                                                                    className="p-1.5 rounded-xl text-slate-500 hover:text-[#0F3F5C] hover:bg-slate-100 border border-transparent hover:border-slate-200 transition"
                                                                    title="Editar documento"
                                                                >
                                                                    <PencilIcon className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setAlertModal({
                                                                            doc,
                                                                            notes: doc.notes || '',
                                                                            alertActive: Boolean(doc.alertActive),
                                                                        })
                                                                    }
                                                                    className={`px-2 py-1.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                                                                        doc.alertActive
                                                                            ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                                                                            : doc.notes
                                                                                ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                                                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300'
                                                                    }`}
                                                                    title="Adicionar observação ou ativar alerta de pendência/ajuste neste item"
                                                                >
                                                                    {doc.alertActive ? '🚨' : doc.notes ? '📝' : '🔔'}
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDeleteDocument(doc)}
                                                                    className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 transition"
                                                                    title="Excluir item da lista"
                                                                >
                                                                    <TrashIcon className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                    </div>
                )}
                    </>
                )}
            </div>

            {/* Add / Edit Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto border border-slate-200">
                        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                            <div className="flex items-center gap-2">
                                <DocumentTextIcon className="h-5 w-5 text-[#0F3F5C]" />
                                <h3 className="text-base font-extrabold text-slate-800">
                                    {editingDoc ? `Editar ${editingDoc.code}` : 'Novo Documento SGQ'}
                                </h3>
                            </div>
                            <button
                                onClick={() => setIsModalOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveModal} className="p-5 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Categoria
                                    </label>
                                    <select
                                        value={formCategory}
                                        onChange={e => handleCategoryChangeInModal(e.target.value as SgqCategory)}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none bg-white font-semibold"
                                    >
                                        {categories.map(c => (
                                            <option key={c.id} value={c.id}>
                                                {c.shortLabel}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Nº Item
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        value={formNumber}
                                        onChange={e => handleNumberChangeInModal(parseInt(e.target.value, 10))}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Código
                                    </label>
                                    <input
                                        type="text"
                                        value={formCode}
                                        onChange={e => setFormCode(e.target.value)}
                                        placeholder="Ex: DSGQ 023"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-bold"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                    Nome do Documento *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={formTitle}
                                    onChange={e => setFormTitle(e.target.value)}
                                    placeholder="Ex: CONTROLE DE DOCUMENTOS EXTERNOS"
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Revisão
                                    </label>
                                    <input
                                        type="text"
                                        value={formRevision}
                                        onChange={e => setFormRevision(e.target.value)}
                                        placeholder="Ex: 00, 01"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Data Atualização
                                    </label>
                                    <input
                                        type="date"
                                        value={formUpdatedAt}
                                        onChange={e => setFormUpdatedAt(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                    Observações (Opcional)
                                </label>
                                <textarea
                                    rows={2}
                                    value={formNotes}
                                    onChange={e => setFormNotes(e.target.value)}
                                    placeholder="Ex: Responsável, periodicidade ou observação para auditoria..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none resize-none"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                    {editingDoc ? 'Adicionar Novos Arquivos (Opcional)' : 'Anexar Arquivos (Opcional)'}
                                </label>
                                <input
                                    type="file"
                                    multiple
                                    accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.txt"
                                    onChange={e => setFormFiles(e.target.files ? (Array.from(e.target.files) as File[]) : [])}
                                    className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-sky-50 file:text-[#0F3F5C] hover:file:bg-sky-100 border border-slate-200 rounded-xl p-1.5"
                                />
                                {formFiles.length > 0 && (
                                    <div className="mt-2 space-y-1">
                                        {formFiles.map((f, idx) => (
                                            <div key={idx} className="text-xs text-slate-600 flex items-center justify-between bg-slate-50 px-2.5 py-1 rounded-lg">
                                                <span className="truncate">{f.name}</span>
                                                <span className="text-slate-400 shrink-0 ml-2">{formatFileSize(f.size)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={formSaving}
                                    className="px-5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-sm font-bold shadow-md transition disabled:opacity-50"
                                >
                                    {formSaving ? 'Salvando...' : editingDoc ? 'Salvar Alterações' : 'Adicionar Documento'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Obrigatório ao Anexar Arquivo: Confirmar se é Revisão e a Data */}
            {attachReviewModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
                        <div className="px-5 py-4 bg-gradient-to-r from-[#092334] to-[#0F3F5C] text-white flex items-center justify-between">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                    Controle de Revisão ISO 9001 • {attachReviewModal.doc.code}
                                </div>
                                <h3 className="text-base font-extrabold !text-white">
                                    Confirmar Revisão e Data do Arquivo
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAttachReviewModal(null)}
                                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmAttachWithRevision} className="p-5 space-y-4 text-sm">
                            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-xs">
                                <div className="font-black text-sky-900 mb-1">
                                    📎 Arquivo(s) selecionado(s) ({attachReviewModal.files.length}):
                                </div>
                                <ul className="space-y-0.5 text-sky-800 font-semibold">
                                    {attachReviewModal.files.map((f, idx) => (
                                        <li key={idx} className="truncate">• {f.name}</li>
                                    ))}
                                </ul>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                                    Este arquivo é uma nova Revisão? *
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setAttachReviewModal(prev =>
                                                prev
                                                    ? {
                                                        ...prev,
                                                        isNewRevision: true,
                                                        revision: computeNextRevision(prev.doc.revision),
                                                    }
                                                    : null
                                            )
                                        }
                                        className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer transition ${
                                            attachReviewModal.isNewRevision
                                                ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        🔄 Sim — Nova Revisão
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setAttachReviewModal(prev =>
                                                prev
                                                    ? {
                                                        ...prev,
                                                        isNewRevision: false,
                                                        revision: prev.doc.revision || '00',
                                                    }
                                                    : null
                                            )
                                        }
                                        className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer transition ${
                                            !attachReviewModal.isNewRevision
                                                ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        📄 Manter Rev. Atual
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Nº da Revisão *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={attachReviewModal.revision}
                                        onChange={e =>
                                            setAttachReviewModal(prev =>
                                                prev ? { ...prev, revision: e.target.value } : null
                                            )
                                        }
                                        placeholder="Ex: 00, 01, 02"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-extrabold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Data da Revisão *
                                    </label>
                                    <input
                                        type="date"
                                        required
                                        value={attachReviewModal.date}
                                        onChange={e =>
                                            setAttachReviewModal(prev =>
                                                prev ? { ...prev, date: e.target.value } : null
                                            )
                                        }
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-bold"
                                    />
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setAttachReviewModal(null)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={!attachReviewModal.revision.trim() || !attachReviewModal.date}
                                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black shadow-md transition disabled:opacity-40 cursor-pointer"
                                >
                                    ✅ Confirmar e Anexar
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal de Observação & Alerta de Pendência por Item */}
            {alertModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
                        <div className="px-5 py-4 bg-gradient-to-r from-[#092334] to-[#0F3F5C] text-white flex items-center justify-between">
                            <div className="min-w-0">
                                <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                                    Observação & Alerta • {alertModal.doc.code}
                                </div>
                                <h3 className="text-sm font-extrabold !text-white truncate">
                                    {alertModal.doc.title}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setAlertModal(null)}
                                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveAlertNote} className="p-5 space-y-4 text-sm">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                    Observação / O que está faltando ou precisa ajustar
                                </label>
                                <textarea
                                    rows={3}
                                    value={alertModal.notes}
                                    onChange={e =>
                                        setAlertModal(prev => (prev ? { ...prev, notes: e.target.value } : null))
                                    }
                                    placeholder="Ex: Falta assinatura da diretoria • Ajustar tabela de amostragem • Atualizar para Rev. 01..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-medium"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setAlertModal(prev => (prev ? { ...prev, alertActive: true } : null))
                                    }
                                    className={`py-2.5 px-3 rounded-xl border text-xs font-black cursor-pointer transition ${
                                        alertModal.alertActive
                                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                            : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                                    }`}
                                >
                                    🚨 Ativar Alerta (Piscando)
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setAlertModal(prev => (prev ? { ...prev, alertActive: false } : null))
                                    }
                                    className={`py-2.5 px-3 rounded-xl border text-xs font-black cursor-pointer transition ${
                                        !alertModal.alertActive
                                            ? 'bg-[#0F3F5C] text-white border-[#0F3F5C] shadow-sm'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    📝 Só Observação (Sem alerta)
                                </button>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                                {alertModal.doc.notes || alertModal.doc.alertActive ? (
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            const next = documents.map(d =>
                                                d.id === alertModal.doc.id
                                                    ? { ...d, notes: undefined, alertActive: false }
                                                    : d
                                            );
                                            await persistDocuments(next);
                                            setAlertModal(null);
                                            showToast('success', `✅ Observação e alerta removidos de ${alertModal.doc.code}.`);
                                        }}
                                        className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                        🗑️ Limpar
                                    </button>
                                ) : (
                                    <span />
                                )}
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setAlertModal(null)}
                                        className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        className="px-5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-sm font-black shadow-md transition cursor-pointer"
                                    >
                                        Salvar
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal: Criar Nova Categoria SGQ (ex: MSGQ) */}
            {isCatModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
                        <div className="px-5 py-4 bg-gradient-to-r from-[#092334] to-[#0F3F5C] text-white flex items-center justify-between">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                    ISO 9001 • Lista Mestra SGQ
                                </div>
                                <h3 className="text-base font-extrabold !text-white">
                                    Nova Categoria de Documento
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsCatModalOpen(false)}
                                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateCategory} className="p-5 space-y-4 text-sm">
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Sigla *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        maxLength={10}
                                        value={newCatCode}
                                        onChange={e => setNewCatCode(e.target.value.toUpperCase())}
                                        placeholder="Ex: MSGQ"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-extrabold uppercase"
                                    />
                                </div>
                                <div className="col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                        Nome Completo *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={newCatTitle}
                                        onChange={e => setNewCatTitle(e.target.value)}
                                        placeholder="Ex: Manual do Sistema de Gestão da Qualidade"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none font-semibold"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                    Descrição / Subtítulo (opcional)
                                </label>
                                <input
                                    type="text"
                                    value={newCatDesc}
                                    onChange={e => setNewCatDesc(e.target.value)}
                                    placeholder="Ex: Manual principal, escopo e diretrizes da qualidade"
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                                    Cor de Destaque
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                    {SGQ_CATEGORY_COLOR_PRESETS.map(p => (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => setNewCatColorId(p.id)}
                                            className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                                                newCatColorId === p.id
                                                    ? 'border-[#0F3F5C] ring-2 ring-[#0F3F5C]/30 bg-slate-50'
                                                    : 'border-slate-200 hover:bg-slate-50'
                                            }`}
                                        >
                                            <span className={`w-3 h-3 rounded-full ${p.swatch}`} />
                                            <span>{p.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsCatModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-sm font-bold shadow-md transition cursor-pointer"
                                >
                                    Criar Categoria
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default QualitySGQManager;
