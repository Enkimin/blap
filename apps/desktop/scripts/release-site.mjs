#!/usr/bin/env node
/*
 * Publish Blap's website (https://blap.utn.lol) together with its Flatpak repository.
 *
 * The site is the `gh-pages` branch of this repo, served by GitHub Pages. Its source is the
 * `site/` folder at the repo root; the Flatpak repository is generated and lives only on
 * that branch, under `flatpak/`:
 *   flatpak/repo/            the OSTree repository `flatpak` reads (signed)
 *   flatpak/blap.flatpakref  one-step install: flatpak install https://blap.utn.lol/flatpak/blap.flatpakref
 *   flatpak/blap.flatpakrepo for `flatpak remote-add`
 *
 * Run from apps/desktop, after the build:
 *   node scripts/release-site.mjs              site + Flatpak repo rebuilt from dist/Blap-<version>-x86_64.flatpak
 *   node scripts/release-site.mjs --site-only  site only; the published Flatpak repo is carried over unchanged
 *   ... --build-only                           stop after writing dist/site-publish, push nothing
 *
 * - Every publish REPLACES the branch with one fresh commit. The Flatpak repo is ~200 MB
 *   of binary files; keeping each release's copy in history would grow the repo without end.
 *   `flatpak update` only downloads the files that changed, so one version is all it needs.
 * - Pushed to origin (Gitea), whose mirror carries it to GitHub. Set SITE_PUSH_URL to push
 *   somewhere else, e.g. Gitea's LAN address; the credentials git already has are used.
 * - GitHub refuses files of 100 MB or more in a push. The script stops if the repo holds one
 *   (the Electron binary is the largest, ~90 MB); publishing Pages through Actions is the way out.
 */
import { readFile, writeFile, mkdir, rm, cp, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { KEY_UID, gpg, gpgHome, keyFingerprint, run } from "./repo-forges.mjs";

const SITE_URL = "https://blap.utn.lol";
const APP_ID = "lol.utn.blap";
const BRANCH = "master"; // the branch electron-builder's bundle carries; existing installs are on it
const GITHUB_FILE_LIMIT = 100 * 1024 * 1024;

const flags = new Set(process.argv.slice(2));
const here = fileURLToPath(new URL(".", import.meta.url));
const desktopDir = join(here, "..");
const repoRoot = join(desktopDir, "..", "..");
const pkg = JSON.parse(await readFile(join(desktopDir, "package.json"), "utf8"));
const version = pkg.version;
const outDir = join(desktopDir, "dist", "site-publish");
const flatpakDir = join(outDir, "flatpak");
const git = (args, opts = {}) =>
    run("git", args, { cwd: repoRoot, ...opts })
        .toString()
        .trim();

/** `ostree` itself is rarely installed; the Flatpak builder app carries one. */
function ostree(args) {
    try {
        return run("ostree", args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch {
        return run("flatpak", [
            "run",
            `--filesystem=${dirname(outDir)}`,
            "--command=ostree",
            "org.flatpak.Builder",
            ...args,
        ]);
    }
}

async function largestFile(dir) {
    let largest = { size: 0, path: "" };
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const { size } = await stat(path);
        if (size > largest.size) largest = { size, path };
    }
    return largest;
}

/** Build the signed Flatpak repository for this version in dist/site-publish/flatpak. */
async function buildFlatpakRepo() {
    if (version.includes("-"))
        throw new Error(`${version} is a dev build; the Flatpak repository only carries full releases.`);
    const bundle = join(desktopDir, "dist", `Blap-${version}-x86_64.flatpak`);
    if (!existsSync(bundle))
        throw new Error(`Blap-${version}-x86_64.flatpak is not in dist/. Build the flatpak target first.`);
    const repo = join(flatpakDir, "repo");
    const sign = [`--gpg-sign=${keyFingerprint()}`, `--gpg-homedir=${gpgHome}`];
    await mkdir(flatpakDir, { recursive: true });
    ostree([`--repo=${repo}`, "init", "--mode=archive-z2"]);
    run("flatpak", ["build-import-bundle", "--no-update-summary", ...sign, repo, bundle]);
    run("flatpak", [
        "build-update-repo",
        "--title=Blap",
        `--comment=Blap, a Discord-style Matrix client`,
        ...sign,
        repo,
    ]);

    const key = gpg(outDir, ["--export", KEY_UID]).toString("base64");
    const common = `Title=Blap\nUrl=${SITE_URL}/flatpak/repo/\nHomepage=${SITE_URL}\nGPGKey=${key}\n`;
    await writeFile(
        join(flatpakDir, "blap.flatpakrepo"),
        `[Flatpak Repo]\n${common}Comment=Blap, a Discord-style Matrix client\n`,
    );
    // RuntimeRepo lets flatpak fetch the freedesktop runtime Blap runs on from Flathub when it is missing.
    await writeFile(
        join(flatpakDir, "blap.flatpakref"),
        `[Flatpak Ref]\nName=${APP_ID}\nBranch=${BRANCH}\nIsRuntime=false\n${common}` +
            `RuntimeRepo=https://dl.flathub.org/repo/flathub.flatpakrepo\n`,
    );
    console.log(`Built the Flatpak repository for ${version}`);
}

/** Carry the Flatpak repository over from the branch as published now. */
function keepPublishedFlatpakRepo() {
    git(["fetch", "--quiet", "origin", "gh-pages"]);
    try {
        execFileSync("sh", ["-c", `git archive FETCH_HEAD flatpak | tar -x -C "${outDir}"`], {
            cwd: repoRoot,
            stdio: "pipe",
        });
        console.log("Kept the published Flatpak repository as it is");
    } catch {
        console.log("The published site has no Flatpak repository yet; publishing the site without one");
    }
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp(join(repoRoot, "site"), outDir, { recursive: true });
if (flags.has("--site-only")) keepPublishedFlatpakRepo();
else await buildFlatpakRepo();

const largest = await largestFile(outDir);
console.log(`Largest file: ${(largest.size / 1e6).toFixed(1)} MB`);
if (largest.size >= GITHUB_FILE_LIMIT) {
    throw new Error(
        `${largest.path} is ${(largest.size / 1e6).toFixed(0)} MB; GitHub refuses files of 100 MB or more.`,
    );
}
if (flags.has("--build-only")) process.exit(0);

// One fresh commit holding exactly dist/site-publish, made through a throwaway index so the
// working tree and the current branch are left alone.
const env = { ...process.env, GIT_INDEX_FILE: join(desktopDir, "dist", "site-publish.index"), GIT_WORK_TREE: outDir };
await rm(env.GIT_INDEX_FILE, { force: true });
git(["add", "--all", "--force", "."], { env });
const tree = git(["write-tree"], { env });
const what = flags.has("--site-only") ? "Site update" : `Site and Flatpak repository for ${version}`;
const commit = git([
    "commit-tree",
    tree,
    "-m",
    `${what}\n\nGenerated by apps/desktop/scripts/release-site.mjs from site/.`,
]);
await rm(env.GIT_INDEX_FILE, { force: true });
const target = process.env.SITE_PUSH_URL ?? "origin";
run("git", ["push", "--force", target, `${commit}:refs/heads/gh-pages`], { cwd: repoRoot, stdio: "inherit" });
console.log(`Published ${commit.slice(0, 10)} to gh-pages. GitHub Pages rebuilds ${SITE_URL} within a few minutes.`);
