// SEC-KEY-01 — reproducible, checksum-pinned fetch of the Gitleaks secret scanner
// ---------------------------------------------------------------------------
// Downloads the official Gitleaks release archive for this platform from GitHub, verifies the
// ARCHIVE against the pinned SHA-256, extracts the one executable, verifies THAT against its own
// pinned SHA-256 and size, and only then stages it at tools/security/vendor/gitleaks[.exe].
// The binary is GITIGNORED (never committed); this script makes it reproducible (owner / CI /
// a fresh clone re-fetches). Same pattern as tools/avatar/fetch-cwebp.mjs.
//
//   node tools/security/fetch-gitleaks.mjs
//
// Zero npm dependencies: Node global fetch + minimal built-in readers for .tar.gz (zlib.gunzipSync +
// ustar headers) and .zip (zlib.inflateRawSync). Source = the official github.com/gitleaks release.
// This downloads + stages a third-party binary — run it deliberately.
//
// PROVENANCE of the pins, stated plainly (2026-12-22): the archive hashes are the values in the
// release's own gitleaks_8.30.1_checksums.txt (sha256 061476c2…4a52fae), and they also equal the
// SHA-256 digests GitHub's release API reports for the assets, and our own hash of the downloaded
// bytes — three sources that agree. The EXTRACTED-binary hashes were computed by us from those
// verified archives. Gitleaks publishes no detached signature that this script checks; the pin is
// a guard against silent drift and a swapped download, not a signature verification.
// ---------------------------------------------------------------------------

import { mkdirSync, writeFileSync, existsSync, readFileSync, chmodSync } from "node:fs";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
export const VENDOR = join(HERE, "vendor");

export const VERSION = "8.30.1";

// One entry per supported platform. Anything else fails loudly instead of guessing.
export const PINS = Object.freeze({
  "linux-x64": Object.freeze({
    asset: `gitleaks_${VERSION}_linux_x64.tar.gz`,
    archiveSha256: "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
    archiveBytes: 8230402,
    entry: "gitleaks",
    exeSha256: "88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509",
    exeBytes: 21958840,
    out: "gitleaks",
  }),
  "win32-x64": Object.freeze({
    asset: `gitleaks_${VERSION}_windows_x64.zip`,
    archiveSha256: "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e",
    archiveBytes: 8438883,
    entry: "gitleaks.exe",
    exeSha256: "17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c",
    exeBytes: 22575104,
    out: "gitleaks.exe",
  }),
});

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** The pin for a platform key such as "linux-x64", or null when the platform is not supported. */
export function pinFor(platform = process.platform, arch = process.arch) {
  return PINS[`${platform}-${arch}`] ?? null;
}

export function releaseUrl(pin) {
  return `https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${pin.asset}`;
}

/** Where the vendored binary lives for this platform (whether or not it exists yet). */
export function vendoredPath(pin = pinFor()) {
  if (!pin) throw new Error(`gitleaks: unsupported platform ${process.platform}-${process.arch}`);
  return join(VENDOR, pin.out);
}

// Runtime guard for consumers (scan wrapper, tests): present AND the pinned one?
// Returns { ok, reason, ... } — never throws, so a caller can turn it into its own clear failure.
export function verifyVendoredGitleaks(path, pin = pinFor()) {
  if (!pin) return { ok: false, reason: "unsupported-platform", how: "supported: " + Object.keys(PINS).join(", ") };
  const p = path ?? vendoredPath(pin);
  if (!existsSync(p)) {
    return { ok: false, reason: "missing", path: p,
      how: "node tools/security/fetch-gitleaks.mjs   (downloads Gitleaks " + VERSION + " and verifies the pinned checksums)" };
  }
  const buf = readFileSync(p);
  const got = sha256(buf);
  if (got !== pin.exeSha256 || buf.length !== pin.exeBytes) {
    return { ok: false, reason: "checksum-mismatch", path: p, sha256: got, expected: pin.exeSha256,
      how: "delete " + p + " and re-run: node tools/security/fetch-gitleaks.mjs" };
  }
  return { ok: true, reason: "pinned", path: p, sha256: got };
}

// ── minimal .tar.gz reader (ustar regular files), enough for a Gitleaks release ────────────────
export function extractTarGzEntry(gz, wantName) {
  const tar = gunzipSync(gz);
  let off = 0;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break; // end-of-archive marker
    const field = (start, len) => header.subarray(start, start + len).toString("utf8").replace(/\0.*$/s, "");
    const name = field(0, 100);
    const prefix = header.subarray(257, 263).toString("latin1").startsWith("ustar") ? field(345, 155) : "";
    const full = (prefix ? prefix + "/" : "") + name;
    const size = parseInt(field(124, 12).trim() || "0", 8);
    const type = String.fromCharCode(header[156] || 0x30);
    if (!Number.isFinite(size) || size < 0) throw new Error("bad tar header size");
    const dataStart = off + 512;
    if ((type === "0" || type === "\0") && full.replace(/^\.\//, "") === wantName) {
      if (dataStart + size > tar.length) throw new Error("truncated tar entry");
      return Buffer.from(tar.subarray(dataStart, dataStart + size));
    }
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  throw new Error("entry not found in tar: " + wantName);
}

// ── minimal ZIP reader (store + deflate), mirrors tools/avatar/fetch-cwebp.mjs ─────────────────
function findEOCD(buf) {
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error("not a zip (no EOCD)");
}
export function extractZipEntry(buf, wantName) {
  const eocd = findEOCD(buf);
  const total = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error("bad central dir entry");
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const fnLen = buf.readUInt16LE(off + 28);
    const exLen = buf.readUInt16LE(off + 30);
    const cmLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + fnLen).replace(/\\/g, "/");
    if (name === wantName) {
      if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error("bad local header");
      const lfn = buf.readUInt16LE(localOff + 26);
      const lex = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lfn + lex;
      const data = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error("unsupported zip compression method " + method);
    }
    off += 46 + fnLen + exLen + cmLen;
  }
  throw new Error("entry not found in zip: " + wantName);
}

/** Verify an archive against its pin and return the verified executable bytes. Throws on any mismatch. */
export function verifiedExecutableFromArchive(archive, pin) {
  const archiveSha = sha256(archive);
  if (archiveSha !== pin.archiveSha256 || archive.length !== pin.archiveBytes) {
    throw new Error(`archive ${pin.asset} sha256 ${archiveSha} (${archive.length} B)\n  != pinned ${pin.archiveSha256} (${pin.archiveBytes} B)` +
      "\n  refusing to extract an unpinned download");
  }
  const exe = pin.asset.endsWith(".zip") ? extractZipEntry(archive, pin.entry) : extractTarGzEntry(archive, pin.entry);
  const exeSha = sha256(exe);
  if (exeSha !== pin.exeSha256 || exe.length !== pin.exeBytes) {
    throw new Error(`extracted ${pin.entry} sha256 ${exeSha} (${exe.length} B)\n  != pinned ${pin.exeSha256} (${pin.exeBytes} B)` +
      "\n  refusing to install an unpinned scanner");
  }
  return exe;
}

async function main() {
  const pin = pinFor();
  if (!pin) throw new Error(`unsupported platform ${process.platform}-${process.arch}; supported: ${Object.keys(PINS).join(", ")}`);
  const url = releaseUrl(pin);
  console.log("Fetching Gitleaks " + VERSION + " …\n  " + url);
  const res = await fetch(url);
  if (!res.ok) throw new Error("download failed: HTTP " + res.status);
  const archive = Buffer.from(await res.arrayBuffer());
  console.log("  downloaded " + (archive.length / 1024 / 1024).toFixed(2) + " MB");

  // Verify BEFORE staging: an unpinned scanner must never reach vendor/, because every later scan
  // trusts it to report what it finds.
  const exe = verifiedExecutableFromArchive(archive, pin);

  mkdirSync(VENDOR, { recursive: true });
  const out = vendoredPath(pin);
  writeFileSync(out, exe);
  if (process.platform !== "win32") chmodSync(out, 0o755);
  console.log("✔ extracted → " + out + "  (sha " + pin.exeSha256.slice(0, 16) + "… = pinned)");
}

// Only download when run deliberately. Importing this module must never reach for the network.
const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main().catch((e) => { console.error("✖ fetch-gitleaks failed:", e.message); process.exit(1); });
}
