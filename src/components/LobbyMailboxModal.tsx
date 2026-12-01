import React from 'react';
import { Mail, X, Clock, ShieldBan, ShieldAlert, Eye, CheckCircle2, Ban } from 'lucide-react';
import type { MailboxReportItem } from '../types/mailbox';

interface LobbyMailboxModalProps {
  items: MailboxReportItem[];
  onClose: () => void;
}

const REASON_LABELS: Record<string, string> = {
  HACK: 'Trapaça Geral',
  AUTO_CLICKER: 'Auto Clicker / Macro',
  FLY_SPEED: 'Fly / Speed Hack',
  KILLAURA_REACH: 'KillAura / Reach',
  OTHER: 'Comportamento Suspeito',
};

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatBlacklistRemaining(expiresAt?: number): string {
  if (!expiresAt) return '6 dias';
  const diff = expiresAt - Date.now();
  if (diff <= 0) return 'Expirada';
  const totalMin = Math.ceil(diff / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h restantes` : `${days} dias restantes`;
  return `${Math.max(1, hours)}h restantes`;
}

function getStatusMeta(item: MailboxReportItem) {
  switch (item.status) {
    case 'analyzing':
    case 'monitoring':
      return {
        label: 'Sob Análise',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
        Icon: Clock,
      };
    case 'blacklisted':
      return {
        label: `Blacklist 6 dias (${formatBlacklistRemaining(item.blacklistExpiresAt)})`,
        badgeClass: 'bg-red-500/15 text-red-300 border-red-400/40',
        Icon: Ban,
      };
    case 'banned':
      return {
        label: 'Banido',
        badgeClass: 'bg-red-600/20 text-red-200 border-red-500/50',
        Icon: ShieldBan,
      };
    case 'kicked':
      return {
        label: 'Expulso',
        badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-400/40',
        Icon: ShieldAlert,
      };
    case 'monitoring_saved':
      return {
        label: 'Suspeita Salva · Monitorando',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/40',
        Icon: Eye,
      };
    case 'completed_clean':
    default:
      return {
        label: 'Sem Provas',
        badgeClass: 'bg-stone-700/60 text-stone-300 border-stone-600/70',
        Icon: CheckCircle2,
      };
  }
}

export const LobbyMailboxModal: React.FC<LobbyMailboxModalProps> = ({ items, onClose }) => {
  return (
    <div
      id="lobby-mailbox-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4 pointer-events-auto"
    >
      <div
        id="lobby-mailbox-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[82vh] bg-[#080d1a]/95 border border-white/15 rounded-xl shadow-2xl text-stone-100 font-sans flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Mail className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-bold tracking-wide text-white">Correio · Denúncias</h2>
          </div>
          <button
            id="btn-close-mailbox"
            type="button"
            onClick={onClose}
            aria-label="Fechar correio"
            className="w-8 h-8 rounded-md flex items-center justify-center text-stone-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {items.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Mail className="w-8 h-8 text-stone-500 mx-auto" />
              <p className="text-xs text-stone-300 font-medium">Nenhuma denúncia enviada ainda.</p>
              <p className="text-[11px] text-stone-500 max-w-xs mx-auto leading-relaxed">
                Quando você denunciar um jogador na partida ou no replay, acompanhe aqui a análise do servidor (30s a 2 min) e a resposta.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const meta = getStatusMeta(item);
              const StatusIcon = meta.Icon;
              return (
                <div
                  key={item.id}
                  className="rounded-lg bg-stone-900/80 border border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        Alvo: <span className="text-amber-300">{item.targetName}</span>
                      </div>
                      <div className="text-[11px] text-stone-400 mt-0.5">
                        {REASON_LABELS[item.reason] || item.reason} · {formatDateTime(item.timestamp)}
                      </div>
                    </div>

                    <div
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold ${meta.badgeClass}`}
                    >
                      <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{meta.label}</span>
                    </div>
                  </div>

                  {item.details && (
                    <div className="text-[11px] text-stone-400 italic border-l-2 border-stone-700 pl-2">
                      "{item.details}"
                    </div>
                  )}

                  {item.actionSummary && (
                    <div className="text-xs text-stone-200 bg-stone-950/70 border border-white/6 rounded px-2.5 py-2 leading-relaxed">
                      {item.actionSummary}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
