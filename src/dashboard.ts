import "dotenv/config";
import { createDashboardServer } from "./dashboard-server";

const host = process.env.HOST ?? "127.0.0.1";
const port = process.env.PORT ? Number(process.env.PORT) : 4173;
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Invalid PORT "${process.env.PORT}". Expected integer 0..65535.`);
  process.exit(1);
}

const app = createDashboardServer({
  host,
  port,
  storePath: process.env.DASHBOARD_STORE_PATH ?? ".scholera-dashboard-jobs.json",
});

app
  .start()
  .then(({ url }) => {
    console.log(`Scholera Applied AI Take-Home Dashboard running at ${url}`);
    console.log(`Default core gradeAnswer remains frozen at V2.1; Studio assisted workflow uses VNext.`);
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    void app.stop().then(() => process.exit(0));
  });
}

