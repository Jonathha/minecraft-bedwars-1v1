import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';

interface ReportModalProps {
  opponentName: string;
  isBotMatch: boolean;
  hasReported?: boolean;
  reportFeedback: { status: string; message: string; alreadyReported?: boolean; suspicionDetected?: boolean; suspicionLevel?: string } | null;
  onSubmit: (reason: string, details: string) => void;
  onClose: () => void;
}

const REPORT_OPTIONS = [
  { id: 'HACK', label: 'HACK (Trapaça geral)' },
  { id: 'AUTO_CLICKER', label: 'Auto Clicker / Macro' },
  { id: 'FLY_SPEED', label: 'Fly / Speed Hack' },
  { id: 'KILLAURA_REACH', label: 'KillAura / Reach' },
  { id: 'OTHER', label: 'Outro comportamento suspeito' },
];

export const ReportModal: React.FC<ReportModalProps> = ({
  opponentName,
  isBotMatch,
  hasReported = false,
  reportFeedback,
  onSubmit,
  onClose,
}) => {
  const [selectedReason, setSelectedReason] = useState('HACK');
  const [details, setDetails] = useState('');
  const isLocked = hasReported || Boolean(reportFeedback?.alreadyReported);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    onSubmit(selectedReason, details);
  };

  return (
    <div
      id="report-modal-backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-2 sm:p-4 pointer-events-auto"
    >
      <div
        id="report-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm max-h-[92dvh] overflow-y-auto bg-stone-900 border-2 border-stone-700 rounded-xl shadow-2xl p-3.5 sm:p-4 text-stone-100 font-sans"
      >
        <div className="flex items-center justify-between pb-3 border-b border-stone-800">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-red-400" />
            <h3 className="text-sm font-bold tracking-wide">Denunciar Jogador</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar denúncia"
            className="p-1 rounded hover:bg-stone-800 text-stone-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isBotMatch ? (
          <div className="py-5 text-xs text-stone-300 text-center space-y-3">
            <p>Você está em uma partida contra Bot ({opponentName}). Denúncias estão disponíveis em partidas contra jogadores online.</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-stone-700 hover:bg-stone-600 rounded text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="pt-3 space-y-3">
            <div className="text-xs text-stone-400">
              Alvo: <strong className="text-stone-200">{opponentName}</strong>
            </div>

            <div className="space-y-1.5">
              {REPORT_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                    selectedReason === opt.id
                      ? 'bg-red-950/50 border-red-500/70 text-white'
                      : 'bg-stone-800/60 border-stone-700/70 text-stone-300 hover:bg-stone-800'
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={opt.id}
                    checked={selectedReason === opt.id}
                    onChange={() => setSelectedReason(opt.id)}
                    className="accent-red-500"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <input
              type="text"
              maxLength={160}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Detalhes opcionais (ex: batendo muito rápido)"
              className="w-full px-3 py-2 rounded-lg bg-stone-950 border border-stone-700 text-xs text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-red-500"
            />

            {reportFeedback && (
              <div
                className={`text-xs px-3 py-2.5 rounded-lg border whitespace-pre-line leading-relaxed max-h-48 overflow-y-auto ${
                  reportFeedback.status === 'error'
                    ? 'bg-red-950/60 border-red-500/50 text-red-200'
                    : reportFeedback.suspicionDetected
                      ? 'bg-rose-950/65 border-rose-400/60 text-rose-100'
                      : 'bg-amber-950/50 border-amber-500/50 text-amber-100'
                }`}
              >
                {reportFeedback.message}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs text-stone-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                id="btn-submit-report"
                type="submit"
                disabled={isLocked}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  isLocked
                    ? 'bg-stone-700 text-stone-400 cursor-not-allowed opacity-75'
                    : 'bg-red-600 hover:bg-red-500 text-white cursor-pointer'
                }`}
              >
                {isLocked ? 'Denúncia Enviada' : 'Enviar Denúncia'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
