import { useState } from "react";
import { useEvent } from "../lib/event";
import { useApi } from "../lib/hooks";

/** The judging round a screen shows: the main one, or another round that has a rubric. */
export function useRound() {
  const { base } = useEvent();
  const rounds = useApi<{ items: { id: string; name: string; hasRubric: boolean }[] }>(base ? `${base}/rounds` : null);
  const [picked, setPicked] = useState("current");
  const open = (rounds.data?.items ?? []).filter((r) => r.hasRubric);
  const round = open.some((r) => r.id === picked) ? picked : (open[0]?.id ?? "current");
  const picker = open.length > 1 && (
    <select aria-label="Judging round" value={round} onChange={(e) => setPicked(e.target.value)}>
      {open.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </select>
  );
  return { round, picker };
}
