// Copies the face model (code + weights) into public/face so the site serves it
// itself: nothing is fetched from other websites. Runs after npm install.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules/@vladmandic/face-api");
if (!existsSync(pkg)) { console.log("face model: package not installed, skipping"); process.exit(0); }
const out = join(root, "public/face");
mkdirSync(join(out, "models"), { recursive: true });
cpSync(join(pkg, "dist/face-api.esm.js"), join(out, "face-api.esm.js"));
for (const m of ["ssd_mobilenetv1_model", "face_landmark_68_model", "face_recognition_model"]) {
  cpSync(join(pkg, `model/${m}-weights_manifest.json`), join(out, `models/${m}-weights_manifest.json`));
  cpSync(join(pkg, `model/${m}.bin`), join(out, `models/${m}.bin`));
}
console.log("face model: copied to public/face");
