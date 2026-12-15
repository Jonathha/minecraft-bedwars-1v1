import React from 'react';
import { Mail, ArrowUpRight } from 'lucide-react';

interface MailboxButtonProps {
  unreadCount?: number;
  analyzingCount?: number;
  onClick: () => void;
  placement?: 'menu' | 'lobby';
  isMobile?: boolean;
}

export const MailboxButton: React.FC<MailboxButtonProps> = ({
  unreadCount = 0,
  analyzingCount = 0,
  onClick,
  placement = 'lobby',
  isMobile = false,
}) => {
  const count = unreadCount > 0 ? unreadCount : analyzingCount;
  const isMenu = placement === 'menu';
  const positionClass = isMenu
    ? 'bottom-4 right-4 sm:bottom-7 sm:right-7'
    : isMobile
      ? 'top-3 left-3'
      : 'bottom-4 left-4 sm:bottom-6 sm:left-6';

  return (
    <button
      id={isMenu ? 'btn-menu-mailbox' : 'btn-lobby-mailbox'}
      type="button"
      onClick={onClick}
      aria-label={count > 0 ? `Abrir correio, ${count} atualizações` : 'Abrir correio'}
      className={`fixed z-40 pointer-events-auto group flex items-center gap-3 min-h-[50px] px-3.5 sm:px-4 rounded-xl border border-white/14 bg-[#111820]/94 text-white shadow-[0_8px_28px_rgba(0,0,0,0.32)] backdrop-blur-md cursor-pointer transition-[transform,background,border-color,box-shadow] duration-200 ease-out hover:bg-[#1a252e] hover:border-white/25 hover:shadow-[0_12px_34px_rgba(0,0,0,0.4)] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 ${positionClass}`}
    >
      <span className="relative grid place-items-center w-9 h-9 rounded-lg bg-[#26343b] text-[#f0c878] transition-colors duration-200 group-hover:bg-[#33444b]">
        <Mail className="w-[18px] h-[18px]" strokeWidth={1.8} />
        {count > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#d85b4b] border-2 border-[#111820] text-white text-[10px] font-bold leading-[14px] tabular-nums">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </span>
      <span className="flex flex-col items-start gap-0.5 min-w-[76px]">
        <span className="text-[13px] font-semibold leading-none tracking-[0.01em]">Correio</span>
        <span className="text-[10px] leading-none text-white/55">
          {unreadCount > 0 ? 'Novas atualizações' : analyzingCount > 0 ? 'Análises em andamento' : 'Central de atividade'}
        </span>
      </span>
      <ArrowUpRight className="w-4 h-4 text-white/35 transition-all duration-200 group-hover:text-white/80 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
    </button>
  );
};
