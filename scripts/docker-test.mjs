import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const project = "pasarloka-test-" + randomUUID().replaceAll("-", "");
function compose(...args) {
  execFileSync(
    "docker",
    [
      "compose",
      "-p",
      project,
      "-f",
      "compose.yaml",
      "-f",
      "compose.test.yaml",
      ...args,
    ],
    { stdio: "inherit" },
  );
}
try {
  compose("up", "--no-build", "--wait", "--wait-timeout", "150", "-d");
  execFileSync(process.execPath, ["tests/browser.mjs"], {
    stdio: "inherit",
    env: { ...process.env, PILOT_TEST_PROJECT: project },
  });
} finally {
  compose("down", "--volumes");
}
