// Shows what the plugin reads for one pull request with a token. GitHub: the pipeline state and the check counts.
// Check names are left out: a fine-grained token cannot read them (GitHub has no Checks permission for it).
// Bitbucket: the build statuses and the mergeability checks. Run it without arguments to see how to call it.
const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql";
const BITBUCKET_API_URL = "https://api.bitbucket.org/2.0";
const USER_AGENT = "pr-vitals-check-token";
const USAGE = [
  "Usage:",
  "  GITHUB_TOKEN=... node scripts/check-token.mjs github <owner>/<repo> <number>",
  "  BITBUCKET_TOKEN=... node scripts/check-token.mjs bitbucket <workspace>/<repo> <number>",
].join("\n");

const GITHUB_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      statusCheckRollup { state contexts {
        checkRunCountsByState { state count }
        statusContextCountsByState { state count }
      } }
    }
  }
}`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function request(hostName, url, { headers, ...options }) {
  try {
    return await fetch(url, { ...options, headers: { ...headers, "User-Agent": USER_AGENT } });
  } catch (error) {
    // The message of a fetch error can hold the token, so only the code of its cause is printed.
    const code = error?.cause?.code;
    fail(`The request to ${hostName} failed${code ? ` (${code})` : ""}. Check the network, and that the token has no line break.`);
  }
}

async function checkGitHub(token, owner, name, number) {
  const response = await request("GitHub", GITHUB_GRAPHQL_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: GITHUB_QUERY, variables: { owner, name, number } }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) {
    fail(`GitHub error ${response.status}: ${body.message ?? body.errors?.map((error) => error.message).join("; ") ?? "unknown"}`);
  }

  const pullRequest = body.data?.repository?.pullRequest;
  if (!pullRequest) fail(`Pull request ${owner}/${name}#${number} is not visible to this token.`);
  const rollup = pullRequest.statusCheckRollup;
  if (!rollup) fail("No checks on this pull request.");
  const describe = (counts) => counts.filter(({ count }) => count > 0).map(({ state, count }) => `${count} ${state}`).join(", ") || "none";
  console.log(`Pipeline\t${rollup.state}`);
  console.log(`CheckRun\t${describe(rollup.contexts.checkRunCountsByState)}\t(check runs, such as GitHub Actions jobs)`);
  console.log(`StatusContext\t${describe(rollup.contexts.statusContextCountsByState)}\t(commit statuses, such as the builds of a CI server)`);
}

async function getBitbucket(token, path) {
  const response = await request("Bitbucket", `${BITBUCKET_API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const missing = (body.error?.detail?.required ?? []).filter((scope) => !(body.error.detail.granted ?? []).includes(scope));
    const reason = missing.length > 0 ? `the token lacks ${missing.join(", ")}` : (body.error?.message ?? "unknown");
    fail(`Bitbucket error ${response.status}: ${reason}`);
  }
  return body;
}

async function checkBitbucket(token, workspace, repo, number) {
  const pullRequest = `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repo)}/pullrequests/${number}`;
  const statuses = await getBitbucket(token, `${pullRequest}/statuses?pagelen=100&fields=values.state`);
  const counts = {};
  for (const { state } of statuses.values ?? []) counts[state] = (counts[state] ?? 0) + 1;
  const builds = Object.entries(counts).map(([state, count]) => `${count} ${state}`).join(", ") || "none";
  console.log(`Builds\t${builds}`);

  const checks = await getBitbucket(token, `${pullRequest}/mergeability/checks`);
  for (const check of checks.values ?? []) {
    if (check.type?.startsWith("custom_")) continue;
    const name = check.check?.kind ?? check.type;
    console.log(`${name}\t${check.status}${check.reason ? ` (${check.reason})` : ""}`);
  }
}

const HOSTS = {
  github: { tokenVariable: "GITHUB_TOKEN", check: checkGitHub },
  bitbucket: { tokenVariable: "BITBUCKET_TOKEN", check: checkBitbucket },
};

const [hostArgument, repoPath, numberText] = process.argv.slice(2);
if (!Object.hasOwn(HOSTS, hostArgument ?? "")) fail(USAGE);
const host = HOSTS[hostArgument];
const token = process.env[host.tokenVariable];
const [owner, repo] = (repoPath ?? "").split("/");
const number = Number(numberText);
if (!token || !owner || !repo || !Number.isInteger(number) || number <= 0) fail(USAGE);
await host.check(token, owner, repo, number);
