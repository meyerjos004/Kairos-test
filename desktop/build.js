// KING_LIVEWEB (Nov 28): one command per channel.
//   node build.js test            -> KAIROS OS TEST installer (test.kairos.meyerlabs.dev), local file only
//   node build.js test --release  -> same, published to github.com/meyerjos004/Kairos-test/releases (installed TEST apps update themselves)
//   node build.js live [--release] -> KAIROS OS Beta (Live). --release publishes to the rewind repo: only when King says "push"/"release".
// The site itself is loaded live from the web, so site updates never need a new build; a build is only for the app shell.
const { execSync } = require("child_process"), fs = require("fs"), path = require("path");
const ch = process.argv[2] === "live" ? "live" : "test", release = process.argv.includes("--release");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
const d = new Date(), stamp = String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0");
const C = ch === "test"
  ? { home: "https://test.kairos.meyerlabs.dev/", appId: "com.kairos.os.test", name: "KAIROS OS TEST", slug: "kairos-os-test", repo: "Kairos-test", version: "0.99." + stamp }
  : { home: process.env.KAIROS_LIVE_HOME || "https://meyerjos004.github.io/rewind/", appId: "com.kairos.os", name: "KAIROS OS Beta", slug: "kairos-os", repo: "rewind", version: pkg.version };
// KING_APPICON (King, Nov 28): TEST app = the red K, Live app = the new black K
fs.copyFileSync(path.join(__dirname, "..", ch === "test" ? "icon-512.png" : "brand/k-icon-512.png"), path.join(__dirname, "build", "icon.png"));
// KING_INSTALLER (King, Nov 28: "the installer shouldn't be what runs the app"): a real setup wizard (choose folder, desktop + Start menu
// shortcuts, "Run KAIROS" box at the end), the channel's own install folder (TEST never overwrites Live), and the K icon on the installer too.
fs.copyFileSync(path.join(__dirname, "build", ch === "test" ? "icon-test.ico" : "icon-live.ico"), path.join(__dirname, "build", "icon.ico"));
fs.writeFileSync(path.join(__dirname, "channel.json"), JSON.stringify({ channel: ch, home: C.home, built: d.toISOString() }, null, 1));
execSync("node copy-web.js", { cwd: __dirname, stdio: "inherit" });
const bin = path.join(__dirname, "node_modules", ".bin", process.platform === "win32" ? "electron-builder.cmd" : "electron-builder");
const args = ["--win", "--x64", "--publish", release ? "always" : "never",
  `-c.appId=${C.appId}`, `-c.productName="${C.name}"`, `-c.extraMetadata.version=${C.version}`, `-c.extraMetadata.productName="${C.name}"`,
  `-c.win.artifactName=${C.name.replace(/ /g, "-")}-Setup-\${version}.\${ext}`, `-c.nsis.shortcutName="${C.name}"`, `-c.nsis.uninstallDisplayName="${C.name}"`,
  `-c.extraMetadata.name=${C.slug}`, `-c.publish.provider=github`, `-c.publish.owner=meyerjos004`, `-c.publish.repo=${C.repo}`, `-c.publish.releaseType=release`];
console.log("building", ch, C.version, release ? "(publishing to " + C.repo + ")" : "(local only)");
execSync(`"${bin}" ${args.join(" ")}`, { cwd: __dirname, stdio: "inherit", shell: true });
