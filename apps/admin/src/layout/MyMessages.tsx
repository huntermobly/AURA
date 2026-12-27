import { useState } from "react";
import { Bell } from "lucide-react";
import { Dialog } from "../components/common";
import { useSession } from "../auth/Session";
import { useEvent } from "../lib/event";
import { fmtDate } from "../lib/format";
import { useApi } from "../lib/hooks";

interface Message {
  id: string;
  text: string;
  sentAt: string;
}

/** Bell in the top bar: this staff member's reminders, alerts and announcements. */
export function MyMessages() {
  const { base } = useEvent();
  const { user } = useSession();
  const key = `messages-seen:${user?.uid}`;
  const list = useApi<{ items: Message[] }>(base ? `${base}/my-messages` : null, { refetchInterval: 15_000 });
  const [seen, setSeen] = useState(() => localStorage.getItem(key) ?? "");
  const [open, setOpen] = useState(false);
  const items = list.data?.items ?? [];
  const unread = items.filter((m) => m.sentAt > seen).length;

  const show = () => {
    setOpen(true);
    const newest = items[0]?.sentAt;
    if (!newest) return;
    localStorage.setItem(key, newest);
    setSeen(newest);
  };

  return (
    <>
      <button className="round-btn bell" onClick={show} aria-label={unread ? `My messages, ${unread} new` : "My messages"} title="My messages">
        <Bell size={19} strokeWidth={1.9} />
        {unread > 0 && <b>{unread > 9 ? "9+" : unread}</b>}
      </button>
      {open && (
        <Dialog title="My messages" onClose={() => setOpen(false)}>
          {items.length === 0 && <p className="hint">Nothing yet. Task reminders, alerts and announcements for you appear here.</p>}
          <ul className="my-messages">
            {items.map((m) => (
              <li key={m.id}>
                <span>{m.text}</span>
                <small className="muted">{fmtDate(m.sentAt)}</small>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
