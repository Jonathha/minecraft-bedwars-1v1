import React, { useEffect, useMemo, useState } from 'react';
import { Search, X, Clock3, ShieldBan, ShieldAlert, Eye, CheckCircle2, Ban, ChevronDown, Mail, Inbox } from 'lucide-react';
import type { MailboxReportItem } from '../types/mailbox';

interface LobbyMailboxModalProps {
  items: MailboxReportItem[];
  onClose: () => void;
}

type MailFilter = 'all' | 'pending' | 'resolved' | 'action';

const REASON_LABELS: Record<string, string> = {
  HACK: 'Trapaça',
  AUTO_CLICKER: 'Automação de cliques',
  FLY_SPEED: 'Movimento irregular',
  KILLAURA_REACH: 'Alcance ou ataque irregular',
  OTHER: 'Comportamento suspeito',
};

function formatDateTime(ts: number): string {
  if (!Number.isFinite(ts)) return 'Data indisponível';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBlacklistRemaining(expiresAt?: number): string {
  if (!expiresAt) return 'Prazo não informado';
  const diff = expiresAt - Date.now();
  if (diff <= 0) return 'Prazo encerrado';
  const totalMin = Math.ceil(diff / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h restantes` : `${days} dias restantes`;
  return `${Math.max(1, hours)}h restantes`;
}

function getStatusMeta(item: MailboxReportItem) {
  switch (item.status) {
    case 'analyzing':
    case 'monitoring':
      if (item.suspicionLevel === 'high' || item.suspicionLevel === 'confirmed') {
        return {
          label: 'Suspeita elevada em análise',
          detail: 'Indícios fortes detectados na pré-análise — revisão final prioritária em andamento',
          Icon: ShieldAlert,
          tone: 'action' as const,
        };
      }
      return { label: 'Em análise', detail: 'A equipe está verificando o registro', Icon: Clock3, tone: 'pending' as const };
    case 'blacklisted':
      return { label: 'Restrição aplicada', detail: formatBlacklistRemaining(item.blacklistExpiresAt), Icon: Ban, tone: 'action' as const };
    case 'banned':
      return { label: 'Banimento aplicado', detail: 'Ação confirmada pelo servidor', Icon: ShieldBan, tone: 'action' as const };
    case 'kicked':
      return { label: 'Removido da partida', detail: 'Ação confirmada pelo servidor', Icon: ShieldAlert, tone: 'action' as const };
    case 'monitoring_saved':
      return { label: 'Em monitoramento', detail: 'Registro preservado para acompanhamento', Icon: Eye, tone: 'pending' as const };
    case 'completed_clean':
    default:
      return { label: 'Análise concluída', detail: 'Nenhuma infração foi confirmada', Icon: CheckCircle2, tone: 'resolved' as const };
  }
}

export const LobbyMailboxModal: React.FC<LobbyMailboxModalProps> = ({ items, onClose }) => {
  const [filter, setFilter] = useState<MailFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => b.timestamp - a.timestamp),
    [items]
  );

  const counts = useMemo(() => ({
    all: items.length,
    pending: items.filter((item) => ['analyzing', 'monitoring', 'monitoring_saved'].includes(item.status)).length,
    resolved: items.filter((item) => item.status === 'completed_clean').length,
    action: items.filter((item) => ['blacklisted', 'kicked', 'banned'].includes(item.status)).length,
  }), [items]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR');
    return sortedItems.filter((item) => {
      const meta = getStatusMeta(item);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'pending' && meta.tone === 'pending') ||
        (filter === 'resolved' && meta.tone === 'resolved') ||
        (filter === 'action' && meta.tone === 'action');
      if (!matchesFilter) return false;
      if (!query) return true;
      const haystack = [
        item.targetName,
        REASON_LABELS[item.reason] || item.reason,
        item.details,
        item.actionSummary,
        meta.label,
      ].join(' ').toLocaleLowerCase('pt-BR');
      return haystack.includes(query);
    });
  }, [sortedItems, filter, search]);

  const filters: { id: MailFilter; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'pending', label: 'Em análise' },
    { id: 'action', label: 'Com ação' },
    { id: 'resolved', label: 'Concluídas' },
  ];

  return (
    <div
      id="lobby-mailbox-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#080d12]/70 backdrop-blur-sm p-0 sm:p-5 pointer-events-auto"
    >
      <section
        id="lobby-mailbox-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mailbox-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[860px] h-[94dvh] max-h-[760px] sm:h-auto sm:max-h-[88dvh] bg-[#f4f4f1] text-[#202522] rounded-t-[20px] sm:rounded-[18px] shadow-[0_28px_90px_rgba(0,0,0,0.38)] overflow-hidden flex flex-col"
      >
        <header className="shrink-0 px-4 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-4 border-b border-[#dfe2dc] bg-white">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#e9ece6] text-[#39433d] grid place-items-center shrink-0">
                <Inbox className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" strokeWidth={1.8} />
              </div>
              <div className="min-w-0">
                <h2 id="mailbox-title" className="text-[16px] sm:text-[19px] font-bold tracking-[-0.025em] leading-tight">Central de atividade</h2>
                <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#737b74]">Acompanhe o retorno das suas denúncias.</p>
              </div>
            </div>
            <button
              id="btn-close-mailbox"
              type="button"
              onClick={onClose}
              aria-label="Fechar correio"
              className="w-10 h-10 -mr-1 -mt-1 rounded-xl grid place-items-center text-[#69716b] hover:bg-[#eef0eb] hover:text-[#202522] active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#777f75]"
            >
              <X className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-3 sm:mt-4">
            <div className="rounded-xl bg-[#f4f5f1] px-2.5 sm:px-3 py-2 sm:py-2.5">
              <div className="text-[10px] uppercase tracking-[0.09em] font-semibold text-[#7c847d]">Registros</div>
              <div className="mt-0.5 sm:mt-1 text-[17px] sm:text-[19px] leading-none font-bold tabular-nums">{counts.all}</div>
            </div>
            <div className="rounded-xl bg-[#f4f5f1] px-2.5 sm:px-3 py-2 sm:py-2.5">
              <div className="text-[10px] uppercase tracking-[0.09em] font-semibold text-[#7c847d]">Em análise</div>
              <div className="mt-0.5 sm:mt-1 text-[17px] sm:text-[19px] leading-none font-bold tabular-nums">{counts.pending}</div>
            </div>
            <div className="rounded-xl bg-[#f4f5f1] px-2.5 sm:px-3 py-2 sm:py-2.5">
              <div className="text-[10px] uppercase tracking-[0.09em] font-semibold text-[#7c847d]">Com ação</div>
              <div className="mt-0.5 sm:mt-1 text-[17px] sm:text-[19px] leading-none font-bold tabular-nums">{counts.action}</div>
            </div>
          </div>
        </header>

        <div className="shrink-0 px-4 sm:px-6 pt-3 sm:pt-4 pb-2.5 sm:pb-3 space-y-2.5 sm:space-y-3 bg-[#f4f4f1]">
          <label className="flex items-center gap-2.5 h-11 px-3.5 rounded-xl border border-[#d9ddd6] bg-white focus-within:border-[#8d978d] focus-within:ring-2 focus-within:ring-[#8d978d]/15 transition">
            <Search className="w-4 h-4 text-[#858d86] shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar jogador, motivo ou resultado"
              className="w-full bg-transparent outline-none text-[13px] text-[#202522] placeholder:text-[#9aa19a]"
            />
          </label>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {filters.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setFilter(entry.id)}
                aria-pressed={filter === entry.id}
                className={`shrink-0 min-h-9 px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold border transition-colors cursor-pointer ${filter === entry.id ? 'bg-[#27332d] border-[#27332d] text-white' : 'bg-white border-[#dfe2dc] text-[#667068] hover:bg-[#ecefe9]'}`}
              >
                {entry.label}
                <span className={`ml-1.5 tabular-nums ${filter === entry.id ? 'text-white/65' : 'text-[#929a92]'}`}>
                  {counts[entry.id]}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-5 space-y-2.5">
          {visibleItems.length === 0 ? (
            <div className="min-h-[220px] h-full flex flex-col items-center justify-center text-center px-5">
              <div className="w-12 h-12 rounded-2xl bg-white border border-[#e1e4de] grid place-items-center text-[#8b938b]">
                <Mail className="w-5 h-5" />
              </div>
              <p className="mt-4 text-sm font-semibold text-[#39413b]">
                {items.length === 0 ? 'Seu correio está vazio' : 'Nenhum registro encontrado'}
              </p>
              <p className="mt-1 max-w-[290px] text-xs leading-relaxed text-[#818981]">
                {items.length === 0
                  ? 'Quando você enviar uma denúncia durante uma partida, o retorno da análise aparecerá aqui.'
                  : 'Tente outro termo ou selecione uma categoria diferente.'}
              </p>
              {items.length > 0 && (search || filter !== 'all') && (
                <button
                  type="button"
                  onClick={() => { setSearch(''); setFilter('all'); }}
                  className="mt-4 min-h-10 px-4 rounded-lg bg-white border border-[#dfe2dc] text-xs font-semibold text-[#39413b] hover:bg-[#ecefe9] transition-colors cursor-pointer"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            visibleItems.map((item) => {
              const meta = getStatusMeta(item);
              const StatusIcon = meta.Icon;
              const expanded = expandedId === item.id;
              return (
                <article key={item.id} className="rounded-xl border border-[#dfe2dc] bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    aria-expanded={expanded}
                    className="w-full text-left p-3.5 sm:p-4 flex items-start gap-3 hover:bg-[#fafbf8] active:bg-[#f3f5f0] transition-colors cursor-pointer"
                  >
                    <span className={`w-9 h-9 rounded-lg shrink-0 grid place-items-center ${meta.tone === 'action' ? 'bg-[#f8e9e6] text-[#a4493f]' : meta.tone === 'pending' ? 'bg-[#f5f0df] text-[#96732e]' : 'bg-[#eaf0e9] text-[#55745a]'}`}>
                      <StatusIcon className="w-[17px] h-[17px]" strokeWidth={1.9} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[13px] font-bold text-[#252c27] truncate max-w-full">{item.targetName}</span>
                        <span className={`text-[10px] font-semibold ${meta.tone === 'action' ? 'text-[#a4493f]' : meta.tone === 'pending' ? 'text-[#96732e]' : 'text-[#55745a]'}`}>{meta.label}</span>
                      </span>
                      <span className="block mt-1 text-[11px] text-[#6f786f]">{REASON_LABELS[item.reason] || item.reason}</span>
                      <span className="block mt-1.5 text-[10px] text-[#9aa19a]">{formatDateTime(item.timestamp)}</span>
                    </span>
                    <ChevronDown className={`w-4 h-4 mt-1 shrink-0 text-[#8d958d] transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
                  </button>
                  {expanded && (
                    <div className="px-4 pb-4 pt-0 border-t border-[#edf0ea]">
                      <div className="pt-3 flex flex-wrap items-start justify-between gap-2 sm:gap-3">
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[#8b938b]">Situação</div>
                          <p className="mt-1 text-xs font-semibold text-[#343c36]">{meta.detail}</p>
                        </div>
                        {item.completedAt && (
                          <div className="sm:text-right shrink-0">
                            <div className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[#8b938b]">Finalizado</div>
                            <p className="mt-1 text-[11px] text-[#6f786f]">{formatDateTime(item.completedAt)}</p>
                          </div>
                        )}
                      </div>
                      {item.details && (
                        <div className="mt-3">
                          <div className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[#8b938b]">Informações enviadas</div>
                          <p className="mt-1 text-xs leading-relaxed text-[#5f685f] whitespace-pre-wrap break-words">{item.details}</p>
                        </div>
                      )}
                      {item.actionSummary && (
                        <div className="mt-3 rounded-lg bg-[#f3f5f0] border border-[#e5e9e1] p-3">
                          <div className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[#788178]">Retorno da análise</div>
                          <p className="mt-1 text-xs leading-relaxed text-[#414a42] whitespace-pre-wrap break-words">{item.actionSummary}</p>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
        <footer className="shrink-0 px-4 sm:px-6 py-3 border-t border-[#dfe2dc] bg-white text-[10px] text-[#899189] flex items-center justify-between gap-3">
          <span>Atualizações vinculadas às suas denúncias</span>
          <span className="tabular-nums">{visibleItems.length} de {items.length}</span>
        </footer>
      </section>
    </div>
  );
};
