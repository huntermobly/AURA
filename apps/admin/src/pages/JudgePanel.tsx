import { useState } from "react";
import { Field, Loader, PageIntro, Panel, Status } from "../components/common";
import { useSession } from "../auth/Session";
import { useRound } from "../components/useRound";
import { useEvent } from "../lib/event";
import { useAction, useApi } from "../lib/hooks";
import { fmtDate } from "../lib/format";

// Judge panel (plan A22), built for tablets: assigned teams with progress,
// submission viewer (deck and demo video, both files on the local server) and
// the rubric scoring form.

interface SubRow {
  teamId: string;
  teamName: string;
  track: string | null;
}
interface SubDetail {
  teamId: string;
  pptUrl?: string;
  videoUrl?: string;
  repo?: string;
  submittedAt: string;
  version: number;
  receiptId: string;
  description?: string;
  versions: { version: number; submittedAt: string; receiptId: string }[];
}
interface Criterion {
  id: string;
  name: string;
  weight: number;
  max: number;
}
interface Score {
  teamId: string;
  judgeUid: string;
  criteria: Record<string, number>;
  total: number;
  comment?: string;
  locked: boolean;
}

export function JudgePanel() {
  const { base } = useEvent();
  const { role, user } = useSession();
  const subs = useApi<{ items: SubRow[] }>(base ? `${base}/submissions` : null);
  const { round, picker } = useRound();
  const scores = useApi<{ items: Score[] }>(base ? `${base}/scores?round=${round}` : null);
  const [teamId, setTeamId] = useState<string | null>(null);
  const mine = (scores.data?.items ?? []).filter((s) => role !== "judge" || s.judgeUid === user?.uid);
  const scored = new Map(mine.map((s) => [s.teamId, s]));
  const done = (subs.data?.items ?? []).filter((s) => scored.get(s.teamId)?.locked).length;

  return (
    <div className="judge-panel">
      <PageIntro eyebrow="JUDGING" title="Judge panel" subtitle={subs.data ? `${done} of ${subs.data.items.length} submitted` : undefined}
        actions={picker}
      />
      <div className="judge-layout">
        <Panel title="Your teams" className="judge-list">
          <Loader query={subs}>
            {(d) => (
              <ul className="team-pick">
                {d.items.length === 0 && <li className="hint">No submissions assigned to you yet.</li>}
                {d.items.map((s) => {
                  const sc = scored.get(s.teamId);
                  return (
                    <li key={s.teamId}>
                      <button className={teamId === s.teamId ? "on" : ""} onClick={() => setTeamId(s.teamId)}>
                        <span>
                          <b>{s.teamName}</b>
                          <small>{s.track ?? ""}</small>
                        </span>
                        <Status value={sc ? (sc.locked ? "submitted" : "draft") : "to score"} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Loader>
        </Panel>
        <div className="judge-detail">{teamId ? <Submission teamId={teamId} round={round} existing={scored.get(teamId)} /> : <div className="panel blank"><h2>Pick a team</h2><p>Open a team on the left to see their submission and score it.</p></div>}</div>
      </div>
    </div>
  );
}

function Submission({ teamId, round, existing }: { teamId: string; round: string; existing?: Score }) {
  const { base } = useEvent();
  const sub = useApi<SubDetail>(`${base}/submissions/${teamId}`);

  return (
    <Loader query={sub}>
      {(s) => {
        // Browsers show PDFs in the page; PowerPoint files are downloaded and opened on this computer.
        const slides = s.pptUrl && /\.pptx?$/i.test(s.pptUrl);
        return (
          <div>
            <Panel title={`Submission v${s.version}`} actions={<small className="muted">Received {fmtDate(s.submittedAt)} · receipt {s.receiptId}</small>}>
              {s.description && <p>{s.description}</p>}
              <div className="viewer-grid">
                {slides ? (
                  <div className="viewer empty">
                    <a className="secondary" href={s.pptUrl} download>
                      Download the PowerPoint
                    </a>
                  </div>
                ) : s.pptUrl ? (
                  <iframe title="Presentation" src={s.pptUrl} className="viewer" />
                ) : (
                  <div className="viewer empty">No presentation uploaded</div>
                )}
                {s.videoUrl ? <video src={s.videoUrl} className="viewer" controls preload="metadata" /> : <div className="viewer empty">No video</div>}
              </div>
              {s.repo && (
                <p>
                  Code: <code>{s.repo}</code>
                </p>
              )}
              {s.versions.length > 1 && (
                <p className="hint">
                  Versions: {s.versions.map((v) => `v${v.version} (${fmtDate(v.submittedAt)})`).join(" · ")}
                </p>
              )}
            </Panel>
            <ScoreForm key={`${teamId}:${round}:${existing?.total ?? "new"}:${existing?.locked ?? false}`} teamId={teamId} round={round} existing={existing} />
          </div>
        );
      }}
    </Loader>
  );
}

function ScoreForm({ teamId, round, existing }: { teamId: string; round: string; existing?: Score }) {
  const { base } = useEvent();
  const { role } = useSession();
  const rubric = useApi<{ criteria: Criterion[] }>(`${base}/rubric/${round}`);
  const { run, busy } = useAction();
  // Initial values come from the saved score; the parent remounts this form
  // (key) when the team or the saved score changes.
  const [values, setValues] = useState<Record<string, number>>(existing?.criteria ?? {});
  const [comment, setComment] = useState(existing?.comment ?? "");
  const [reason, setReason] = useState("");

  const criteria = rubric.data?.criteria ?? [];
  const total = criteria.reduce((t, c) => t + ((values[c.id] ?? 0) / c.max) * c.weight, 0);
  const complete = criteria.every((c) => values[c.id] !== undefined);
  const locked = existing?.locked;
  const judgeQuery = role === "judge" ? "" : existing ? `?judgeUid=${existing.judgeUid}` : null;

  const save = (submit: boolean) =>
    run<{ total: number; locked: boolean }>(
      "PUT",
      `${base}/scores/${teamId}${judgeQuery ?? ""}`,
      { criteria: values, comment: comment || undefined, submit, reason: locked ? reason : undefined, round },
      (r) => (r.locked ? `Submitted: ${r.total}/100` : `Draft saved: ${r.total}/100`),
    );

  if (role !== "judge" && judgeQuery === null) return <Panel title="Score"><p className="hint">Organizers can only correct an existing judge's score.</p></Panel>;

  return (
    <Panel title="Score" actions={<span className="score-total">{Math.round(total * 100) / 100} / 100</span>}>
      <Loader query={rubric}>
        {() => (
          <>
            {criteria.map((c) => (
              <div key={c.id} className="score-row">
                <label htmlFor={`c-${c.id}`}>
                  <b>{c.name}</b> <small className="muted">weight {c.weight}%</small>
                </label>
                <input id={`c-${c.id}`} type="range" min={0} max={c.max} step={1} value={values[c.id] ?? 0} onChange={(e) => setValues({ ...values, [c.id]: Number(e.target.value) })} />
                <output>
                  {values[c.id] ?? "–"} / {c.max}
                </output>
              </div>
            ))}
            <Field label="Feedback for the team">
              <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            {locked && (
              <Field label="Reason for changing a submitted score (required, audited)">
                <input value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
            <div className="button-row end">
              {!locked && (
                <button className="secondary" disabled={busy || !complete} onClick={() => save(false)}>
                  Save draft
                </button>
              )}
              <button className="primary" disabled={busy || !complete || (locked && reason.trim().length < 3)} onClick={() => save(true)}>
                {locked ? "Save change" : "Submit and lock"}
              </button>
            </div>
          </>
        )}
      </Loader>
    </Panel>
  );
}
