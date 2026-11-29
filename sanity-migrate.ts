// sanity-migrate.js
const { execSync } = require("child_process");
const os = require("os");
const path = require("path");

const [, , action, projectId, dataset = "production", file] = process.argv;
const date = new Date().toISOString().slice(0, 10);
const defaultFile = path.join(os.homedir(), "Desktop", `sanity-backup-3-${date}.tar.gz`);
const target = file || defaultFile;

const run = (cmd:any) => execSync(cmd, { stdio: "inherit" });

if (action === "export") {
  run(`npx sanity dataset export ${dataset} "${target}" --project ${projectId} --overwrite`);
} else if (action === "import") {
  run(`npx sanity dataset import "${target}" ${dataset} --project ${projectId} --replace`);
} else {
  console.log("Usage:\n  node sanity-migrate.js export <projectId> [dataset] [file]\n  node sanity-migrate.js import <newProjectId> [dataset] [file]");
}