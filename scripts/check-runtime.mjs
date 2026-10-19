import { fileURLToPath } from "node:url";

// Verified Node 24 baseline as of the dated security remediation. Recheck the
// upstream release/security feed before each deployment; this is not an updater.
export function approvedRuntime(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/u.exec(version);
  return !!match && Number(match[1]) === 24 && Number(match[2]) >= 21;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!approvedRuntime(process.versions.node)) {
    console.error("Install the latest patched Node 24 LTS (at least 24.21.0), reopen the terminal, then rerun tests. See docs/security-remediation.md.");
    process.exitCode = 1;
  } else console.log(`Runtime baseline passed: ${process.version}. Check upstream for newer security patches before deployment.`);
}
