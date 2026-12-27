import { useEffect, useState, type ReactNode } from "react";
import { useEvent } from "../lib/event";
import { useApi, type Page } from "../lib/hooks";
import { DataTable, Loader } from "./common";

export interface Person extends Record<string, unknown> {
  id: string;
  name: string;
  college?: string;
  teamId?: string;
  roomId?: string;
  seat?: string;
  status: string;
  checkedInAt?: string;
  withdrawnAt?: string;
  mergedInto?: string;
}

const LIMIT = 20;

/** Finds a participant by name, with one action per person (check in, give a meal). */
export function PersonSearch({ action }: { action: (p: Person) => ReactNode }) {
  const { base } = useEvent();
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  // Asks the server once the typing stops.
  useEffect(() => {
    const t = setTimeout(() => setName(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const ready = name.length >= 2;
  const found = useApi<Page<Person>>(base && ready ? `${base}/participants?name=${encodeURIComponent(name)}&limit=${LIMIT}` : null);
  return (
    <div className="person-search">
      <input type="search" aria-label="Participant name" placeholder="Type at least 2 letters of the name" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      {ready && (
        <Loader query={found}>
          {(d) => (
            <>
              <DataTable
                rows={d.items.filter((p) => !p.mergedInto)}
                empty="Nobody has that name. Check the spelling."
                columns={[
                  { key: "name", label: "Name", render: (p) => <b>{p.name}</b> },
                  { key: "college", label: "College" },
                  { key: "teamId", label: "Team" },
                  { key: "seat", label: "Room / seat", render: (p) => p.seat ?? p.roomId ?? "—" },
                  { key: "action", label: "", render: action },
                ]}
              />
              {d.next && <p className="hint">Showing the first {LIMIT}. Type more of the name.</p>}
            </>
          )}
        </Loader>
      )}
    </div>
  );
}
