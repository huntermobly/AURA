import { useState } from "react";
import { DataTable, Loader, PageIntro, Pager, Panel, ReasonDialog, Status } from "../components/common";
import { PersonSearch } from "../components/PersonSearch";
import { useSession } from "../auth/Session";
import { useEvent } from "../lib/event";
import { fmtDate, fmtTime } from "../lib/format";
import { useAction, usePaged } from "../lib/hooks";

// Arrival desk: find the person by name and check them in. Organizers can undo
// a mistake.
interface CheckinRow extends Record<string, unknown> {
  id: string;
  name: string;
  ts: string;
  note?: string;
  undoneAt?: string;
  undoReason?: string;
}
type Filter = "all" | "active" | "undone";

export function Checkin() {
  const { base } = useEvent();
  const { role } = useSession();
  const { run, busy } = useAction();
  const [welcome, setWelcome] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [undo, setUndo] = useState<CheckinRow | null>(null);
  const list = usePaged<CheckinRow>(base ? `${base}/checkins?filter=${filter}` : null, 25);
  const checkIn = async (participantId: string) => {
    const r = await run<{ name: string; room: string | null; seat: string | null }>("POST", `${base}/checkins`, { participantId });
    if (r) setWelcome(`${r.name} is checked in. ${r.room ? `Room ${r.room}${r.seat ? `, seat ${r.seat}` : ""}.` : "No room yet."}`);
  };
  return (
    <div>
      <PageIntro eyebrow="ARRIVAL" title="Check-in" subtitle="Ask for their name, look at their college ID, then check them in." />
      {welcome && <div className="big-result ok" role="status">✓ {welcome}</div>}
      <Panel title="Find a participant">
        <PersonSearch
          action={(p) =>
            p.checkedInAt ? (
              <span className="muted">Arrived {fmtTime(p.checkedInAt)}</span>
            ) : p.withdrawnAt || p.status === "rejected" ? (
              <Status value={p.withdrawnAt ? "withdrawn" : "rejected"} />
            ) : (
              <button className="primary" disabled={busy} onClick={() => void checkIn(p.id)}>
                Check in
              </button>
            )
          }
        />
      </Panel>
      <Panel
        title={role === "volunteer" ? "People you checked in" : "All check-ins"}
        actions={
          <select
            aria-label="Show"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as Filter);
              list.reset();
            }}
          >
            <option value="all">All</option>
            <option value="active">Checked in</option>
            <option value="undone">Undone</option>
          </select>
        }
      >
        <Loader query={list}>
          {(d) => (
            <>
              <DataTable
                rows={d.items}
                empty="Nobody yet."
                columns={[
                  { key: "ts", label: "Time", render: (r) => fmtDate(r.ts) },
                  { key: "name", label: "Name" },
                  { key: "note", label: "Note", render: (r) => (r.undoneAt ? `Undone: ${r.undoReason ?? ""}` : (r.note ?? "—")) },
                  ...(role === "volunteer"
                    ? []
                    : [
                        {
                          key: "undo",
                          label: "",
                          render: (r: CheckinRow) =>
                            r.undoneAt ? null : (
                              <button className="text-button" onClick={() => setUndo(r)}>
                                Undo
                              </button>
                            ),
                        },
                      ]),
                ]}
              />
              <Pager page={list.page} hasNext={list.hasNext} next={list.next} previous={list.previous} />
            </>
          )}
        </Loader>
      </Panel>
      {undo && (
        <ReasonDialog
          title={`Undo the check-in of ${undo.name}`}
          description="They count as not arrived again, and can be checked in later."
          confirmLabel="Undo check-in"
          busy={busy}
          onClose={() => setUndo(null)}
          onConfirm={(reason) => run("POST", `${base}/checkins/${undo.id}/undo`, { reason }, "Check-in undone")}
        />
      )}
    </div>
  );
}
