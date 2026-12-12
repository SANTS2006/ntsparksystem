import { buildApp } from "./app.js";
import { startJobs } from "./jobs.js";
import { config } from "./config.js";
buildApp().listen(config.PORT, () => console.log(`API on :${config.PORT}`));
startJobs();
