import React, { useMemo } from 'react';
import type { ConferenceData, StockItem } from '../types';
import { CheckCircleIcon } from './icons';

interface LotHistoryModalProps {
  lot: StockItem;
  allStock?: StockItem[];
  conferences?: ConferenceData[];
  onClose: () => void;
}

const LotHistoryModal: React.FC<LotHistoryModalProps> = ({ lot, allStock = [], conferences = [], onClose }) => {
  const sortedHistory = useMemo(() => {
    const baseEvents: any[] = lot.history ? [...lot.history] : [];

    // Verifica se já existe um evento de Entrada explícito no histórico
    const hasEntryEvent = baseEvents.some((e) => {
      const t = String(e.type || e.action || '').toLowerCase();
      return t.includes('entrada do lote') || t === 'entrada' || t.includes('conferência');
    });

    // Se for um sub-lote convertido (ex.: 7346-1) e ainda não tiver o evento de Entrada do lote de origem,
    // puxa automaticamente do lote de origem + conferência de recebimento!
    if (!hasEntryEvent) {
      let originLotNum = '';
      if (lot.internalLot && lot.internalLot.includes('-')) {
        originLotNum = lot.internalLot.split('-')[0].trim();
      } else {
        const joined = JSON.stringify(baseEvents);
        const m = joined.match(/Lote\s+([A-Za-z0-9]+)/i);
        if (m?.[1]) originLotNum = m[1];
      }

      const originLot = originLotNum
        ? allStock.find(
            (s) =>
              s.id !== lot.id &&
              (s.internalLot || '').trim().toLowerCase() === originLotNum.toLowerCase()
          )
        : undefined;

      if (originLot) {
        const conf = conferences.find(
          (c) =>
            (originLot.conferenceNumber && c.conferenceNumber === originLot.conferenceNumber) ||
            (Array.isArray(c.lots) &&
              c.lots.some((l) => (l.internalLot || '').trim().toLowerCase() === originLotNum.toLowerCase()))
        );

        const rawEntryDate = conf?.date || originLot.history?.[0]?.date || (originLot.entryDate ? `${originLot.entryDate}T12:00:00.000Z` : '');
        const entryDt = rawEntryDate ? new Date(rawEntryDate) : null;
        const entryDateBr = entryDt && !isNaN(entryDt.getTime())
          ? entryDt.toLocaleDateString('pt-BR')
          : (originLot.entryDate ? originLot.entryDate.split('-').reverse().join('/') : '-');
        const entryTimeBr = entryDt && !isNaN(entryDt.getTime())
          ? entryDt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : '-';
        const pesoEntrada = Number(originLot.initialQuantity || originLot.labelWeight || originLot.weight || 0);

        baseEvents.unshift({
          type: `Entrada do Lote (${originLot.internalLot})`,
          date: rawEntryDate || new Date(0).toISOString(),
          details: {
            'Conferência': conf?.conferenceNumber || originLot.conferenceNumber || '-',
            'Fio de Entrada': `${originLot.materialType || 'Fio Máquina'} ${originLot.bitola || ''}`.trim(),
            'Peso de Entrada': pesoEntrada > 0 ? `${Math.round(pesoEntrada).toLocaleString('pt-BR')} kg` : '-',
            'Data': entryDateBr,
            'Horário': entryTimeBr,
            'Responsável': conf?.operator || 'gestor',
          },
        });
      }
    }

    // Normaliza eventos antigos de conversão em formato string para o padrão estruturado limpo
    const normalizedEvents = baseEvents.map((ev) => {
      if (typeof ev.details === 'string' && ev.details.toLowerCase().includes('convertido de fio')) {
        const opMatch = ev.details.match(/OP\s*#?([A-Za-z0-9_-]+)/i);
        const byMatch = ev.details.match(/por\s+([^\s.,]+)/i);
        const evDt = ev.date ? new Date(ev.date) : null;
        const evDateBr = evDt && !isNaN(evDt.getTime()) ? evDt.toLocaleDateString('pt-BR') : '-';
        const evTimeBr = evDt && !isNaN(evDt.getTime())
          ? evDt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : '-';
        const outWeight = Number(lot.initialQuantity || lot.labelWeight || lot.weight || lot.remainingQuantity || 0);
        return {
          ...ev,
          type: 'Conversão (TREFILA 1)',
          details: {
            'OP': opMatch?.[1] ? `#${opMatch[1]}` : (lot.conferenceNumber || '-'),
            'Peso Saída': outWeight > 0 ? `${Math.round(outWeight).toLocaleString('pt-BR')} kg` : '-',
            'Data': evDateBr,
            'Horário': evTimeBr,
            'Responsável': byMatch?.[1] || ev.user || 'gestor',
            'Máquina': 'TREFILA 1',
          },
        };
      }
      return ev;
    });

    return normalizedEvents.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [lot, allStock, conferences]);

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
      <div className="bg-white p-6 rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-center border-b pb-4 mb-6">
          <h2 className="text-2xl font-bold text-slate-800">Histórico do Lote: {lot.internalLot}</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-800 text-3xl">&times;</button>
        </div>
        
        <div className="flex-grow overflow-y-auto pr-4 -ml-4 pl-4">
            {sortedHistory.length > 0 ? (
                <div className="relative">
                    {/* The timeline line */}
                    <div className="absolute top-1 left-2.5 h-full w-0.5 bg-slate-200"></div>
                    
                    {sortedHistory.map((event, index) => (
                        <div key={index} className="relative pl-8 pb-6">
                            {/* The timeline circle */}
                            <div className={`absolute -left-3 top-1 h-5 w-5 bg-slate-600 rounded-full flex items-center justify-center ring-4 ring-white`}>
                                <CheckCircleIcon className="h-3 w-3 text-white" />
                            </div>
                            <p className="text-sm text-slate-500">{new Date(event.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>
                            <h4 className="font-bold text-slate-800">{event.type || (event as any).action || 'Movimentação'}</h4>
                            <div className="mt-2 p-3 bg-slate-50 rounded-md border text-sm text-slate-600 space-y-1">
                                {typeof event.details === 'string' ? (
                                    <p>{event.details}</p>
                                ) : event.details && typeof event.details === 'object' ? (
                                    Object.entries(event.details).map(([key, value]) => (
                                        <p key={key}><strong className="font-semibold text-slate-700">{key}:</strong> {String(value ?? '-')}</p>
                                    ))
                                ) : null}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <p className="text-center text-slate-500 py-10">Nenhum histórico registrado para este lote.</p>
            )}
        </div>

        <div className="flex justify-end pt-4 mt-auto border-t">
          <button type="button" onClick={onClose} className="bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold py-2 px-4 rounded-lg transition">Fechar</button>
        </div>
      </div>
    </div>
  );
};

export default LotHistoryModal;