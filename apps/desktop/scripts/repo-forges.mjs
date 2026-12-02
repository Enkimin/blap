/*
 * Shared by release-apt.mjs and release-pacman.mjs: both keep a package repository as
 * the assets of a rolling prerelease, on git.utn.lol first and then on GitHub.
 */
import { statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export const KEY_UID = "Blap package signing";
export const KEYRING = "blap-archive-keyring.gpg";
export const KEYRING_ASC = "blap-archive-keyring.asc";
const GNUPGHOME = process.env.BLAP_APT_GNUPGHOME ?? join(homedir(), ".blap-signing", "apt-gnupg");

export const run = (cmd, args, opts = {}) =>
    execFileSync(cmd, args, { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"], ...opts });

/** gpg with Blap's package-signing key, run inside `cwd`. */
export const gpg = (cwd, args) =>
    run("gpg", ["--batch", "--yes", "--local-user", KEY_UID, ...args], { cwd, env: { ...process.env, GNUPGHOME } });

/** The 40-character fingerprint of Blap's package-signing key. */
export const keyFingerprint = () =>
    /^fpr:+([0-9A-F]{40}):/m.exec(gpg(homedir(), ["--with-colons", "--fingerprint", KEY_UID]).toString())[1];

/** Where the signing key lives, for tools that take a GnuPG home directory themselves. */
export const gpgHome = GNUPGHOME;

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
        /** Folder that holds every release's downloads; a release's files are at `${base}/<tag>/`. */
        base: `${webBase}/releases/download`,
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

/**
 * The forges to publish to, git.utn.lol first. `--skip-gitea` / `--skip-github` drop one;
 * tokens (FORGE_TOKEN, GITHUB_TOKEN) are only required when something will be written.
 */
export function makeForges(flags) {
    const writing = !flags.has("--verify-only") && !flags.has("--build-only");
    const forges = [];
    if (!flags.has("--skip-gitea")) {
        const api = process.env.FORGE_API ?? "https://git.utn.lol/api/v1";
        const repo = `${process.env.FORGE_OWNER ?? "enki"}/${process.env.FORGE_REPO ?? "blap"}`;
        if (!process.env.FORGE_TOKEN && writing) throw new Error("Set FORGE_TOKEN (or --skip-gitea).");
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
    }
    if (!flags.has("--skip-github")) {
        const repo = `${process.env.GITHUB_OWNER ?? "Enkimin"}/${process.env.GITHUB_REPO ?? "blap"}`;
        if (!process.env.GITHUB_TOKEN && writing) throw new Error("Set GITHUB_TOKEN (or --skip-github).");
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
    }
    return forges;
}

/**
 * Make the rolling prerelease `tag` on forge `f` hold exactly the repo in `dir`.
 * - `packages`: the big package files, uploaded first and skipped when already there at the same size.
 * - `index`: the small files, always replaced, in the order given. Put the file the package
 *   manager reads first LAST, so it never sees an index naming a file that is not up yet.
 * - `isPackage(name)`: true for asset names that are packages; those not in `packages` are removed.
 * The tag must already exist on the forge: a tag created through the release API on a mirror
 * target is pruned by the next mirror sync and takes the release with it.
 */
export function publishRepo(f, { tag, title, body, dir, packages, index, isPackage }) {
    if (!f.call("GET", `/git/refs/tags/${tag}`)?.length && !f.call("GET", `/git/ref/tags/${tag}`)) {
        throw new Error(`Tag ${tag} is not on ${f.name}. Push it to origin first and let the mirror carry it over.`);
    }
    let release = f.call("GET", `/releases/tags/${tag}`);
    if (!release) {
        release = f.call("POST", "/releases", {
            tag_name: tag,
            name: title,
            body,
            draft: false,
            prerelease: true,
            ...f.createExtra,
        });
        console.log(`[${f.name}] created the ${tag} release`);
    } else if (release.body !== body) {
        f.call("PATCH", `/releases/${release.id}`, { body });
    }
    const existing = new Map((release.assets ?? []).map((a) => [a.name, a]));
    const put = (name) => {
        const old = existing.get(name);
        if (old) f.removeAsset(release, old);
        f.upload(release, join(dir, name), name);
        console.log(`[${f.name}] uploaded ${name}`);
    };
    for (const name of packages) {
        // A kept older version is listed in the index but only exists on the forge, not in `dir`.
        let size;
        try {
            size = statSync(join(dir, name)).size;
        } catch {
            if (existing.has(name)) continue;
            throw new Error(`${name} is listed in the index but is neither in ${dir} nor on ${f.name}.`);
        }
        if (existing.get(name)?.size === size) console.log(`[${f.name}] ${name} already uploaded`);
        else put(name);
    }
    for (const name of index) put(name);
    const keep = new Set(packages);
    for (const [name, asset] of existing) {
        if (isPackage(name) && !keep.has(name)) {
            f.removeAsset(release, asset);
            console.log(`[${f.name}] removed old ${name}`);
        }
    }
}
