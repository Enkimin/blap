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
import { statSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "apt";
const KEEP = 2;
const KEY_UID = "Blap package signing";
const KEYRING = "blap-archive-keyring.gpg";
const GNUPGHOME = process.env.BLAP_APT_GNUPGHOME ?? join(homedir(), ".blap-signing", "apt-gnupg");

const flags = new Set(process.argv.slice(2));
const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = JSON.parse(await readFile(join(here, "..", "package.json"), "utf8"));
const version = pkg.version;
const distDir = join(here, "..", "dist");
const repoRoot = join(distDir, "apt-repo");
const repoDir = join(repoRoot, TAG);
const debName = `blap_${version}_amd64.deb`;

const run = (cmd, args, opts = {}) =>
    execFileSync(cmd, args, { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"], ...opts });

/** A forge that holds the repo. Tokens go to curl on stdin so they never show in `ps`. */
function forge({ name, api, uploadUrl, assetPath, webBase, authHeader, multipart, createExtra }) {
    const curl = (args) =>
        execFileSync("curl", ["-sS", "--fail-with-body", "-K", "-", ...args], {
            input: `header = "${authHeader}"\n`,
            stdio: ["pipe", "pipe", "inherit"],
            maxBuffer: 64 * 1024 * 1024,
        }).toString();
    const call = (method, path, body) => {
        const extra = body ? ["-H", "Content-Type: application/json", "-d", JSON.stringify(body)] : [];
        try {
            return JSON.parse(curl(["-X", method, ...extra, `${api}${path}`]) || "{}");
        } catch (e) {
            if (method === "GET") return null; // 404
            throw e;
        }
    };
    return {
        name,
        base: `${webBase}/releases/download`,
        repoUrl: `${webBase}/releases/download/${TAG}`,
        call,
        upload(release, filePath, assetName) {
            const data = multipart
                ? ["-F", `attachment=@${filePath}`]
                : ["-H", "Content-Type: application/octet-stream", "--data-binary", `@${filePath}`];
            curl(["--retry", "4", "--retry-all-errors", "-X", "POST", ...data, uploadUrl(release, assetName)]);
        },
        createExtra,
        removeAsset: (release, asset) => call("DELETE", assetPath(release, asset)),
    };
}

const forges = [];
if (!flags.has("--skip-gitea")) {
    const api = process.env.FORGE_API ?? "https://git.utn.lol/api/v1";
    const repo = `${process.env.FORGE_OWNER ?? "enki"}/${process.env.FORGE_REPO ?? "blap"}`;
    forges.push(
        forge({
            name: "git.utn.lol",
            api: `${api}/repos/${repo}`,
            uploadUrl: (r, n) => `${api}/repos/${repo}/releases/${r.id}/assets?name=${encodeURIComponent(n)}`,
            assetPath: (r, a) => `/releases/${r.id}/assets/${a.id}`,
            webBase: `https://git.utn.lol/${repo}`,
            authHeader: `Authorization: token ${process.env.FORGE_TOKEN}`,
            multipart: true,
        }),
    );
    if (!process.env.FORGE_TOKEN && !flags.has("--verify-only")) throw new Error("Set FORGE_TOKEN (or --skip-gitea).");
}
if (!flags.has("--skip-github")) {
    const repo = `${process.env.GITHUB_OWNER ?? "Enkimin"}/${process.env.GITHUB_REPO ?? "blap"}`;
    forges.push(
        forge({
            name: "GitHub",
            api: `https://api.github.com/repos/${repo}`,
            uploadUrl: (r, n) =>
                `https://uploads.github.com/repos/${repo}/releases/${r.id}/assets?name=${encodeURIComponent(n)}`,
            assetPath: (r, a) => `/releases/assets/${a.id}`,
            webBase: `https://github.com/${repo}`,
            authHeader: `Authorization: Bearer ${process.env.GITHUB_TOKEN}`,
            multipart: false,
            createExtra: { make_latest: "false" },
        }),
    );
    if (!process.env.GITHUB_TOKEN && !flags.has("--verify-only"))
        throw new Error("Set GITHUB_TOKEN (or --skip-github).");
}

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
        previous = parsePackages(run("curl", ["-sSfL", `${forges[0].repoUrl}/Packages`], { stdio: "pipe" }).toString());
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

    const gpg = (args) =>
        run("gpg", ["--batch", "--yes", "--local-user", KEY_UID, ...args], {
            cwd: repoDir,
            env: { ...process.env, GNUPGHOME },
        });
    gpg(["--clearsign", "--output", "InRelease", "Release"]);
    gpg(["--armor", "--detach-sign", "--output", "Release.gpg", "Release"]);
    await writeFile(join(repoDir, KEYRING), gpg(["--export", KEY_UID]));
    await writeFile(join(repoDir, "blap-archive-keyring.asc"), gpg(["--armor", "--export", KEY_UID]));
    return [...stanzas.keys()];
}

const body = ({
    base,
    repoUrl,
}) => `Blap's apt repository for Debian, Ubuntu, Mint and relatives. This is not an app release: the files here are what \`apt\` reads.

Installing a current Blap .deb sets this up by itself. To add it by hand:

\`\`\`
sudo curl -fsSLo /usr/share/keyrings/${KEYRING} ${repoUrl}/${KEYRING}
echo "deb [signed-by=/usr/share/keyrings/${KEYRING}] ${base} ${TAG}/" | sudo tee /etc/apt/sources.list.d/blap.list
sudo apt update && sudo apt install blap
\`\`\`
`;

function publish(f, versions) {
    if (!f.call("GET", `/git/refs/tags/${TAG}`)?.length && !f.call("GET", `/git/ref/tags/${TAG}`)) {
        throw new Error(`Tag ${TAG} is not on ${f.name}. Push it to origin first and let the mirror carry it over.`);
    }
    let release = f.call("GET", `/releases/tags/${TAG}`);
    if (!release) {
        release = f.call("POST", "/releases", {
            tag_name: TAG,
            name: "apt repository",
            body: body(f),
            draft: false,
            prerelease: true,
            ...f.createExtra,
        });
        console.log(`[${f.name}] created the ${TAG} release`);
    } else if (release.body !== body(f)) {
        f.call("PATCH", `/releases/${release.id}`, { body: body(f) });
    }
    const existing = new Map((release.assets ?? []).map((a) => [a.name, a]));
    const put = (name) => {
        const filePath = join(repoDir, name);
        const old = existing.get(name);
        if (old) f.removeAsset(release, old);
        f.upload(release, filePath, name);
        console.log(`[${f.name}] uploaded ${name}`);
    };
    // The package goes up before the index that names it, and InRelease (what apt reads
    // first) goes last, so apt never sees an index pointing at a missing file.
    if (existing.get(debName)?.size === statSync(join(repoDir, debName)).size) {
        console.log(`[${f.name}] ${debName} already uploaded`);
    } else {
        put(debName);
    }
    for (const name of [
        KEYRING,
        "blap-archive-keyring.asc",
        "Packages",
        "Packages.gz",
        "Release",
        "Release.gpg",
        "InRelease",
    ]) {
        put(name);
    }
    const keepDebs = new Set(versions.map((v) => `blap_${v}_amd64.deb`));
    for (const [name, asset] of existing) {
        if (name.endsWith(".deb") && !keepDebs.has(name)) {
            f.removeAsset(release, asset);
            console.log(`[${f.name}] removed old ${name}`);
        }
    }
}

/** Run a real `apt-get update` against the repo in a throwaway root; no sudo needed. */
async function verify(f) {
    const dir = await mkdtemp(join(tmpdir(), "blap-apt-"));
    try {
        for (const d of ["state/lists/partial", "cache/archives/partial"])
            await mkdir(join(dir, d), { recursive: true });
        const keyring = join(dir, KEYRING);
        run("curl", ["-sSfL", "-o", keyring, `${f.repoUrl}/${KEYRING}`]);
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
        console.log(`[${f.name}] apt check passed: ${f.repoUrl} offers blap ${offered}`);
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
