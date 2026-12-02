#!/usr/bin/env node
/*
 * Publish the built desktop artifacts as a GitHub release of Enkimin/blap. This is
 * where Blap looks for updates from 1.2.1 on (see src/updater.ts): the updater reads
 * latest.yml from the release, and the installers are downloaded from it.
 *
 * Run AFTER the build, from apps/desktop, once the version tag has reached GitHub
 * (the Gitea push mirror carries it there shortly after `git push origin vX.Y.Z`):
 *   GITHUB_TOKEN=xxxx node scripts/release-github.mjs [--notes notes.md] [tag]
 *
 * - tag defaults to "v<version>" from package.json.
 * - Uploads latest.yml / latest-linux.yml + installers + blockmaps for that version.
 * - The release stays a draft until every file is up, then is published and marked
 *   latest, so the updater never sees a release with files missing.
 * - Re-runs skip files already uploaded at the same size.
 * - A dev build (a version with a pre-release part, e.g. 1.2.5-dev.1) is published as a
 *   prerelease and never marked latest, so only apps set to the dev update channel see it.
 *
 * File names must not contain spaces: GitHub rewrites them to dots, and latest.yml
 * would then point at a file that does not exist (hence nsis.artifactName).
 */
import { readFile, readdir } from "node:fs/promises";
import { statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OWNER = process.env.GITHUB_OWNER ?? "Enkimin";
const REPO = process.env.GITHUB_REPO ?? "blap";
const token = process.env.GITHUB_TOKEN;
if (!token) {
    console.error("A token is required: set GITHUB_TOKEN to a token that can write releases on the repo.");
    process.exit(1);
}

const args = process.argv.slice(2);
const notesAt = args.indexOf("--notes");
const notesFile = notesAt >= 0 ? args.splice(notesAt, 2)[1] : undefined;

const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = JSON.parse(await readFile(join(here, "..", "package.json"), "utf8"));
const version = pkg.version;
const tag = args[0] ?? `v${version}`;
const devBuild = version.includes("-");
const distDir = join(here, "..", "dist");

const CHANNEL_FILES = new Set(["latest.yml", "latest-linux.yml"]);
const INSTALLER_EXT = /\.(exe|exe\.blockmap|deb|flatpak|pacman|tar\.gz)$/;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** True if the file name carries exactly this version (not "1.2.1-devtest1" for "1.2.1"). */
const hasExactVersion = (name) => new RegExp(`(^|[^0-9A-Za-z])${escapeRegExp(version)}(?=[_.]|-x86_64|$)`).test(name);

/** curl with the token passed on stdin, so it never shows up in the process list. */
function curl(curlArgs) {
    return execFileSync("curl", ["-sS", "--fail-with-body", "-K", "-", ...curlArgs], {
        input: `header = "Authorization: Bearer ${token}"\nheader = "Accept: application/vnd.github+json"\n`,
        stdio: ["pipe", "pipe", "inherit"],
        maxBuffer: 64 * 1024 * 1024,
    }).toString();
}

function api(method, path, body) {
    const extra = body ? ["-H", "Content-Type: application/json", "-d", JSON.stringify(body)] : [];
    try {
        return JSON.parse(
            curl(["-X", method, ...extra, `https://api.github.com/repos/${OWNER}/${REPO}${path}`]) || "{}",
        );
    } catch (e) {
        if (method === "GET") return null; // 404
        throw e;
    }
}

const all = await readdir(distDir);
const files = all.filter((f) => CHANNEL_FILES.has(f) || (hasExactVersion(f) && INSTALLER_EXT.test(f)));
for (const f of files) {
    if (/\s/.test(f)) throw new Error(`"${f}" has a space in its name; GitHub would rename it and break latest.yml.`);
    if (!CHANNEL_FILES.has(f)) continue;
    const found = /^version:\s*(.+)$/m.exec(await readFile(join(distDir, f), "utf8"))?.[1]?.trim();
    if (found !== version) throw new Error(`${f} in dist/ is for "${found}", not ${version}. Rebuild the installers.`);
}
if (!files.includes("latest.yml")) throw new Error("dist/latest.yml is missing; the Windows (nsis) build writes it.");
if (!files.some((f) => !CHANNEL_FILES.has(f))) throw new Error(`No installers for ${version} in ${distDir}.`);

if (!api("GET", `/git/ref/tags/${encodeURIComponent(tag)}`)) {
    throw new Error(`Tag ${tag} is not on ${OWNER}/${REPO} yet. Push it to origin and wait for the mirror to sync.`);
}

const body = notesFile ? await readFile(notesFile, "utf8") : undefined;
let release = api("GET", `/releases/tags/${encodeURIComponent(tag)}`);
if (!release) {
    // A draft is not returned by /releases/tags, so look through the list too.
    release = (api("GET", "/releases?per_page=30") ?? []).find((r) => r.tag_name === tag);
}
if (!release) {
    release = api("POST", "/releases", { tag_name: tag, name: tag, body, draft: true, prerelease: devBuild });
    console.log(`Created draft release ${tag}`);
} else {
    console.log(`Reusing release ${tag}`);
}

const existing = new Map((release.assets ?? []).map((a) => [a.name, a]));
for (const name of files) {
    const filePath = join(distDir, name);
    const size = statSync(filePath).size;
    const already = existing.get(name);
    if (already && already.size === size && !CHANNEL_FILES.has(name)) {
        console.log(`Skipping ${name} (already uploaded)`);
        continue;
    }
    if (already) api("DELETE", `/releases/assets/${already.id}`);
    process.stdout.write(`Uploading ${name} (${(size / 1e6).toFixed(0)} MB)... `);
    curl([
        "--retry",
        "4",
        "--retry-all-errors",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/octet-stream",
        "--data-binary",
        `@${filePath}`,
        `https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
    ]);
    console.log("done");
}

const published = api("PATCH", `/releases/${release.id}`, {
    draft: false,
    prerelease: devBuild,
    make_latest: devBuild ? "false" : "true",
    ...(body ? { body } : {}),
});
console.log(`\nPublished ${published.html_url}`);
console.log(`Updater feed: https://github.com/${OWNER}/${REPO}/releases/download/${tag}/latest.yml`);
