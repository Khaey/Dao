'use client';

import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useUnreadCounts } from '../../lib/unread-store';

/** Total badge = JWT-scoped in-app events + authorized Support replies (one shared reading per session). */
export function useUnreadTotal() {
  const { internal, support } = useUnreadCounts();
  return internal + support;
}

export default function NotificationShortcut() {
  const unread = useUnreadTotal();
  return <nav aria-label="Notifications" data-notification-shortcut className="fixed right-[68px] top-[10px] z-[41] lg:static lg:z-auto">
    <Link href="/app/notifications" aria-label="Ouvrir mes notifications" title={unread > 0 ? `${unread} notification(s) non lue(s)` : 'Mes notifications'}
      className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-black/10 bg-white text-teal transition hover:bg-teal/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
      <Bell size={19} aria-hidden="true" />
      {unread > 0 && <span aria-hidden="true" data-testid="support-bell-count" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-clay px-1 text-[11px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  </nav>;
}
