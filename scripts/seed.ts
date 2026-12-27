// Fills the local database with realistic data (plan D7).
//
// Usage (nothing else has to be running):
//   pnpm seed            wipe the database, then seed
//   pnpm seed --pipeline also run duplicate detection, eligibility and allotment

import { detectDuplicates } from "../apps/server/src/admin/registrations/duplicates.js";
import { runEligibility } from "../apps/server/src/admin/eligibility/engine.js";
import { runAllotment } from "../apps/server/src/admin/allotment/allotment.service.js";
import { stats } from "../apps/server/src/core/stats.js";
import { DEMO_STUDENT_EMAIL, resetDatabase, seed } from "./lib/seed-data.js";

await resetDatabase();
const s = await seed();
console.log(`\nSeeded event ${s.eventId} (code ${s.eventCode}): ${s.participants} participants, ${s.teams} teams.`);

if (process.argv.includes("--pipeline")) {
  const dups = await detectDuplicates(s.eventId);
  const elig = await runEligibility(s.eventId);
  const allot = await runAllotment(s.eventId, "seed");
  console.log(`Duplicates found: ${dups}`);
  console.log(`Eligibility: ${elig.eligible} eligible, ${elig.flagged} flagged, ${elig.rejected} rejected`);
  console.log(`Allotment: ${allot.assigned} seated, ${allot.unassigned.length} unplaced groups, ${allot.capacityViolations} capacity violations`);
  // The pipeline schedules a debounced recount; this script exits first, so recount now.
  await stats.recompute(s.eventId);
}

console.log(`\nStaff logins (password ${s.password}):`);
for (const st of s.staff) {
  console.log(`  ${st.role.padEnd(10)} ${st.email.padEnd(26)}${st.pin ? ` PIN ${st.pin}` : ""}`);
}
console.log(`  student    ${DEMO_STUDENT_EMAIL}`);
console.log(`\nPlanted duplicates: ${s.plantedDuplicates.map((d) => `${d.uids.join("/")} (${d.kind})`).join(", ")}`);
console.log(`Planted ineligible: ${s.ineligible.map((x) => `${x.uid} (${x.why})`).join(", ")}`);
process.exit(0);
