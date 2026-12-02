#!/usr/bin/env node
/*
 * Publish the .deb of this version into Blap's apt repository, so Debian/Ubuntu/Mint
 * users get updates through `apt upgrade`.
 *
 * The repository is a "flat" apt repo whose files are the assets of a rolling release
 * tagged `apt` (a prerelease, so it never becomes "latest" for the in-app updater):
 *   InRelease, Release, Release.gpg, Packages, Packages.gz, the .deb files and the
 *   public signing key. The same signed files go to git.utn.lol first, then GitHub.
 * Users (and the .deb itself, see build/apt/blap.sources) point apt at:
 *   deb [signed-by=/usr/share/keyrings/blap-archive-keyring.gpg] https://github.com/Enkimin/blap/releases/download apt/
 * ("<download root> apt/" rather than "<release url> ./": Gitea answers 404 to the "/./" paths the
 * second form makes apt request.)
 *
 * Run AFTER the build and after release-forge.mjs / release-github.mjs, from apps/desktop:
 *   FORGE_API=http://<lan>/api/v1 FORGE_TOKEN=xxxx GITHUB_TOKEN=xxxx node scripts/release-apt.mjs
 *
 * - The `apt` tag must already exist on both forges (push it to Gitea once; the mirror
 *   carries it to GitHub). The release API must not create it: a tag made on a mirror
 *   target is pruned by the next sync and takes the release with it.
 * - Signs with the key in $BLAP_APT_GNUPGHOME (default ~/.blap-signing/apt-gnupg).
 * - Keeps the newest KEEP versions in the repo and removes older .deb files.
 * - `--skip-gitea` / `--skip-github` publish to one forge only; `--verify-only` just
 *   runs the check below.
 * - Ends by running a real `apt-get update` against each published repo in a throwaway
 *   directory (no root needed) and checking apt offers this version.
 */
import { readFile, writeFile, mkdir, rm, copyFile, mkdtemp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { KEYRING, KEYRING_ASC, KEY_UID, gpg, makeForges, publishRepo, run } from "./repo-forges.mjs";

const TAG = "apt";
const KEEP = 2;

const flags = new Set(process.argv.slice(2));
const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = JSON.parse(await readFile(join(here, "..", "package.json"), "utf8"));
const version = pkg.version;
if (version.includes("-")) throw new Error(`${version} is a dev build; the apt repository only carries full releases.`);
const distDir = join(here, "..", "dist");
const repoRoot = join(distDir, "apt-repo");
const repoDir = join(repoRoot, TAG);
const debName = `blap_${version}_amd64.deb`;
const forges = makeForges(flags);
const repoUrl = (f) => `${f.base}/${TAG}`;

/** Split a Packages index into its stanzas, keyed by version. */
function parsePackages(text) {
    const byVersion = new Map();
    for (const stanza of text.split(/\n\n+/)) {
        const v = /^Version:\s*(.+)$/m.exec(stanza)?.[1]?.trim();
        if (v) byVersion.set(v, stanza.trim());
    }
    return byVersion;
}

const debVersionNewerFirst = (a, b) => {
    try {
        run("dpkg", ["--compare-versions", a, "gt", b]);
        return -1;
    } catch {
        return 1;
    }
};

/** Build the signed repo metadata in dist/apt-repo. Returns the versions the index lists. */
async function buildRepo() {
    const debPath = join(distDir, debName);
    if (!existsSync(debPath)) throw new Error(`${debName} is not in dist/. Build the deb for ${version} first.`);
    const control = run("dpkg-deb", ["-f", debPath, "Version"]).toString().trim();
    if (control !== version) throw new Error(`${debName} says version ${control}, package.json says ${version}.`);

    await rm(repoRoot, { recursive: true, force: true });
    await mkdir(repoDir, { recursive: true });
    await copyFile(debPath, join(repoDir, debName));

    // Carry over the entries of the versions that stay in the repo. git.utn.lol is the
    // source of truth; a first run finds nothing there and starts a fresh index.
    let previous = new Map();
    try {
        previous = parsePackages(
            run("curl", ["-sSfL", `${repoUrl(forges[0])}/Packages`], { stdio: "pipe" }).toString(),
        );
    } catch {
        console.log("No existing Packages index found; starting a new repo.");
    }
    previous.delete(version);
    const stanzas = new Map([[version, run("apt-ftparchive", ["packages", TAG], { cwd: repoRoot }).toString().trim()]]);
    for (const v of [...previous.keys()].sort(debVersionNewerFirst).slice(0, KEEP - 1)) stanzas.set(v, previous.get(v));

    await writeFile(join(repoDir, "Packages"), [...stanzas.values()].join("\n\n") + "\n");
    await writeFile(join(repoDir, "Packages.gz"), run("gzip", ["-9nc", "Packages"], { cwd: repoDir }));
    // Codename must equal the directory in the source line ("apt/"), or apt warns
    // "Conflicting distribution" on every update.
    const releaseOpts = { Origin: "Blap", Label: "Blap", Suite: "stable", Codename: TAG, Architectures: "amd64" };
    const releaseText = run(
        "apt-ftparchive",
        [
            ...Object.entries(releaseOpts).flatMap(([k, v]) => ["-o", `APT::FTPArchive::Release::${k}=${v}`]),
            "release",
            ".",
        ],
        { cwd: repoDir },
    );
    await writeFile(join(repoDir, "Release"), releaseText);

    gpg(repoDir, ["--clearsign", "--output", "InRelease", "Release"]);
    gpg(repoDir, ["--armor", "--detach-sign", "--output", "Release.gpg", "Release"]);
    await writeFile(join(repoDir, KEYRING), gpg(repoDir, ["--export", KEY_UID]));
    await writeFile(join(repoDir, KEYRING_ASC), gpg(repoDir, ["--armor", "--export", KEY_UID]));
    return [...stanzas.keys()];
}

const body = (
    f,
) => `Blap's apt repository for Debian, Ubuntu, Mint and relatives. This is not an app release: the files here are what \`apt\` reads.

Installing a current Blap .deb sets this up by itself. To add it by hand:

\`\`\`
sudo curl -fsSLo /usr/share/keyrings/${KEYRING} ${repoUrl(f)}/${KEYRING}
echo "deb [signed-by=/usr/share/keyrings/${KEYRING}] ${f.base} ${TAG}/" | sudo tee /etc/apt/sources.list.d/blap.list
sudo apt update && sudo apt install blap
\`\`\`
`;

const publish = (f, versions) =>
    publishRepo(f, {
        tag: TAG,
        title: "apt repository",
        body: body(f),
        dir: repoDir,
        packages: versions.map((v) => `blap_${v}_amd64.deb`),
        // InRelease is what apt reads first, so it goes last.
        index: [KEYRING, KEYRING_ASC, "Packages", "Packages.gz", "Release", "Release.gpg", "InRelease"],
        isPackage: (name) => name.endsWith(".deb"),
    });

/** Run a real `apt-get update` against the repo in a throwaway root; no sudo needed. */
async function verify(f) {
    const dir = await mkdtemp(join(tmpdir(), "blap-apt-"));
    try {
        for (const d of ["state/lists/partial", "cache/archives/partial"])
            await mkdir(join(dir, d), { recursive: true });
        const keyring = join(dir, KEYRING);
        run("curl", ["-sSfL", "-o", keyring, `${repoUrl(f)}/${KEYRING}`]);
        await writeFile(join(dir, "sources.list"), `deb [signed-by=${keyring} arch=amd64] ${f.base} ${TAG}/\n`);
        await writeFile(join(dir, "status"), "");
        const opts = [
            `Dir::Etc::sourcelist=${join(dir, "sources.list")}`,
            "Dir::Etc::sourceparts=-",
            `Dir::State=${join(dir, "state")}`,
            `Dir::State::status=${join(dir, "status")}`,
            `Dir::Cache=${join(dir, "cache")}`,
            "Debug::NoLocking=1",
        ].flatMap((o) => ["-o", o]);
        run("apt-get", [...opts, "update", "--error-on=any"], { stdio: ["ignore", "pipe", "pipe"] });
        const offered = /Candidate:\s*(\S+)/.exec(run("apt-cache", [...opts, "policy", "blap"]).toString())?.[1];
        if (offered !== version) throw new Error(`[${f.name}] apt offers blap ${offered}, expected ${version}`);
        console.log(`[${f.name}] apt check passed: ${repoUrl(f)} offers blap ${offered}`);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

if (!flags.has("--verify-only")) {
    const versions = await buildRepo();
    console.log(`Repo index lists: ${versions.join(", ")}`);
    for (const f of forges) publish(f, versions);
}
for (const f of forges) await verify(f);
