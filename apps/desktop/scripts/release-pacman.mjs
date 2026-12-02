#!/usr/bin/env node
/*
 * Publish the Arch package of this version into Blap's pacman repository, so Arch users
 * get updates through `pacman -Syu`.
 *
 * Like the apt repository (release-apt.mjs), the repository is the set of assets of a
 * rolling prerelease, here tagged `pacman`: blap.db, blap.files, their signatures, the
 * package with its signature, and the public signing key. git.utn.lol first, then GitHub.
 * Users add to /etc/pacman.conf:
 *   [blap]
 *   Server = https://github.com/Enkimin/blap/releases/download/pacman
 *
 * Run AFTER the build and the normal release scripts, from apps/desktop:
 *   FORGE_API=http://<lan>/api/v1 FORGE_TOKEN=xxxx GITHUB_TOKEN=xxxx node scripts/release-pacman.mjs
 *
 * - The `pacman` tag must already exist on both forges (see release-apt.mjs for why).
 * - This box is Debian and has no `repo-add`, so the database is written here directly:
 *   a gzipped tar holding one `<name>-<version>/desc` per package, in the format repo-add
 *   produces. A pacman database lists one version per package; the previous package file
 *   stays on the release so a client holding the old database can still fetch it.
 * - `--build-only` stops after writing dist/pacman-repo (usable as a `file://` Server for
 *   testing); `--skip-gitea` / `--skip-github` publish to one forge; `--verify-only` just
 *   checks that each forge serves the database built last.
 */
import { readFile, writeFile, mkdir, rm, copyFile } from "node:fs/promises";
import { existsSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { KEYRING_ASC, KEY_UID, gpg, makeForges, publishRepo, run } from "./repo-forges.mjs";

const TAG = "pacman";
const REPO = "blap"; // the [blap] section name; pacman asks the server for "<name>.db"

const flags = new Set(process.argv.slice(2));
const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = JSON.parse(await readFile(join(here, "..", "package.json"), "utf8"));
const version = pkg.version;
if (version.includes("-"))
    throw new Error(`${version} is a dev build; the pacman repository only carries full releases.`);
const distDir = join(here, "..", "dist");
const repoDir = join(distDir, "pacman-repo");
const forges = makeForges(flags);
const repoUrl = (f) => `${f.base}/${TAG}`;
const isPackageFile = (name) => /\.pkg\.tar\.[a-z0-9]+(\.sig)?$/.test(name);

/** Parse a package's .PKGINFO into key -> list of values. */
function parsePkgInfo(text) {
    const info = new Map();
    let last;
    for (const line of text.split("\n")) {
        const field = /^([a-z]+) = ?(.*)$/.exec(line);
        if (field) {
            last = field[1];
            if (!info.has(last)) info.set(last, []);
            info.get(last).push(field[2].trim());
        } else if (last && /^\s+\S/.test(line)) {
            // fpm writes the description on the line after "pkgdesc =".
            const values = info.get(last);
            values[values.length - 1] = `${values[values.length - 1]} ${line.trim()}`.trim();
        }
    }
    return info;
}

/** The compression of a package file, from its first bytes. */
function compressionOf(file) {
    const fd = openSync(file, "r");
    const magic = Buffer.alloc(6);
    readSync(fd, magic, 0, 6, 0);
    closeSync(fd);
    if (magic.subarray(0, 6).equals(Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]))) return "xz";
    if (magic.subarray(0, 4).equals(Buffer.from([0x28, 0xb5, 0x2f, 0xfd]))) return "zst";
    if (magic.subarray(0, 2).equals(Buffer.from([0x1f, 0x8b]))) return "gz";
    throw new Error(`${file}: unknown compression`);
}

const sha256 = (file) => run("sha256sum", [file]).toString().split(" ")[0];

/** One `%NAME%\nvalue\n\n` block per non-empty field, as in a repo-add database entry. */
const block = (name, values) => {
    const list = [values].flat().filter((v) => v !== undefined && v !== "");
    return list.length ? `%${name}%\n${list.join("\n")}\n\n` : "";
};

/** Build the signed repository in dist/pacman-repo. Returns the package files it expects on the forge. */
async function buildRepo() {
    const source = join(distDir, `blap-${version}.pacman`);
    if (!existsSync(source)) throw new Error(`blap-${version}.pacman is not in dist/. Build the pacman target first.`);
    const info = parsePkgInfo(run("bsdtar", ["-xOf", source, ".PKGINFO"]).toString());
    const one = (key) => info.get(key)?.[0] ?? "";
    const pkgver = one("pkgver");
    if (pkgver.replace(/-\d+$/, "") !== version) {
        throw new Error(`The package says version ${pkgver}, package.json says ${version}.`);
    }
    const fileName = `${one("pkgname")}-${pkgver}-${one("arch")}.pkg.tar.${compressionOf(source)}`;
    const entry = `${one("pkgname")}-${pkgver}`;

    await rm(repoDir, { recursive: true, force: true });
    await mkdir(join(repoDir, "db", entry), { recursive: true });
    await copyFile(source, join(repoDir, fileName));
    gpg(repoDir, ["--detach-sign", "--output", `${fileName}.sig`, fileName]);

    const desc =
        block("FILENAME", fileName) +
        block("NAME", one("pkgname")) +
        block("BASE", one("pkgbase") || one("pkgname")) +
        block("VERSION", pkgver) +
        block("DESC", one("pkgdesc")) +
        block("GROUPS", info.get("group")) +
        block("CSIZE", String(statSync(source).size)) +
        block("ISIZE", one("size")) +
        block("SHA256SUM", sha256(source)) +
        block("PGPSIG", (await readFile(join(repoDir, `${fileName}.sig`))).toString("base64")) +
        block("URL", one("url")) +
        block("LICENSE", info.get("license")) +
        block("ARCH", one("arch")) +
        block("BUILDDATE", one("builddate")) +
        block("PACKAGER", one("packager")) +
        block("REPLACES", info.get("replaces")) +
        block("CONFLICTS", info.get("conflict")) +
        block("PROVIDES", info.get("provides")) +
        block("DEPENDS", info.get("depend")) +
        block("OPTDEPENDS", info.get("optdepend"));
    const files = run("bsdtar", ["-tf", source])
        .toString()
        .split("\n")
        .filter((f) => f && !/^\.[A-Z]+$/.test(f))
        .sort();

    // blap.db holds desc only; blap.files (read by `pacman -F`) holds desc and the file list.
    const dbDir = join(repoDir, "db");
    const tar = (out) => run("bsdtar", ["-czf", join(repoDir, out), "--uid", "0", "--gid", "0", "-C", dbDir, entry]);
    await writeFile(join(dbDir, entry, "desc"), desc);
    tar(`${REPO}.db`);
    await writeFile(join(dbDir, entry, "files"), block("FILES", files));
    tar(`${REPO}.files`);
    await rm(dbDir, { recursive: true });
    for (const name of [`${REPO}.db`, `${REPO}.files`])
        gpg(repoDir, ["--detach-sign", "--output", `${name}.sig`, name]);
    await writeFile(join(repoDir, KEYRING_ASC), gpg(repoDir, ["--armor", "--export", KEY_UID]));

    // Keep the package the published database names today, for clients that have not refreshed yet.
    const packages = [fileName, `${fileName}.sig`];
    try {
        const oldDb = join(repoDir, ".previous.db");
        run("curl", ["-sSfL", "-o", oldDb, `${repoUrl(forges[0])}/${REPO}.db`], { stdio: "pipe" });
        const previous = /%FILENAME%\n(.+)\n/.exec(run("bsdtar", ["-xOf", oldDb]).toString())?.[1];
        await rm(oldDb);
        if (previous && previous !== fileName) packages.push(previous, `${previous}.sig`);
    } catch {
        console.log("No published database found; starting a new repo.");
    }
    console.log(`Built ${repoDir}: ${fileName}`);
    return packages;
}

const fingerprint = () =>
    /^fpr:+([0-9A-F]{40}):/m.exec(gpg(distDir, ["--with-colons", "--fingerprint", KEY_UID]).toString())[1];

const body = (
    f,
) => `Blap's pacman repository for Arch Linux and relatives. This is not an app release: the files here are what \`pacman\` reads.

Trust Blap's signing key, add the repository, install:

\`\`\`
curl -fsSLO ${repoUrl(f)}/${KEYRING_ASC}
sudo pacman-key --add ${KEYRING_ASC}
sudo pacman-key --lsign-key ${fingerprint()}
printf '\\n[${REPO}]\\nServer = ${repoUrl(f)}\\n' | sudo tee -a /etc/pacman.conf
sudo pacman -Sy ${REPO}
\`\`\`

After that, \`sudo pacman -Syu\` updates Blap with the rest of the system.
`;

/** No pacman on this box: check that the forge serves the database that was just built. */
function verify(f) {
    const local = sha256(join(repoDir, `${REPO}.db`));
    const remote = createHash("sha256")
        .update(run("curl", ["-sSfL", `${repoUrl(f)}/${REPO}.db`]))
        .digest("hex");
    if (local !== remote) throw new Error(`[${f.name}] serves a different ${REPO}.db than the one in ${repoDir}.`);
    console.log(`[${f.name}] check passed: ${repoUrl(f)}/${REPO}.db is the database built here`);
}

if (!flags.has("--verify-only")) {
    const packages = await buildRepo();
    if (flags.has("--build-only")) process.exit(0);
    for (const f of forges) {
        publishRepo(f, {
            tag: TAG,
            title: "pacman repository",
            body: body(f),
            dir: repoDir,
            packages,
            // blap.db is what pacman reads first, so it goes last.
            index: [KEYRING_ASC, `${REPO}.files`, `${REPO}.files.sig`, `${REPO}.db.sig`, `${REPO}.db`],
            isPackage: isPackageFile,
        });
    }
}
for (const f of forges) verify(f);
