import { createApp } from "./app.js";
import { config } from "./core/config.js";
import { stats } from "./core/stats.js";
import { ensureDefaultTemplates } from "./core/templates.js";
import { startJobs } from "./jobs/index.js";
import { startDelivery } from "./messages/delivery.js";

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(`hackos-server listening on ${config.publicUrl} (this computer only)`);
});

const stopJobs = startJobs();
let stopDelivery = () => {};
ensureDefaultTemplates()
  .then((n) => n && console.log(`[templates] created ${n} default message templates`))
  .catch((e) => console.error("[templates] could not create defaults", e))
  .finally(() => { stopDelivery = startDelivery(); });

async function shutdown() {
  stopJobs();
  stopDelivery();
  await stats.flushAll().catch(() => {});
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
