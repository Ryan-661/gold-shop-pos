import { spawn } from "node:child_process";
import process from "node:process";
import electron from "electron";
import { StringDecoder } from "node:string_decoder";
import console from "node:console";
import { Buffer } from "node:buffer";

if (!process.stdin.isTTY || !process.stdin.setRawMode) {
  console.error(
    "Owner setup requires an interactive owner-controlled terminal.",
  );
  process.exitCode = 1;
} else {
  async function secret(prompt) {
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    return new Promise((resolve, reject) => {
      let value = "";
      const decoder = new StringDecoder("utf8");
      const done = () => {
        process.stdin.off("data", data);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write("\n");
      };
      const data = (buffer) => {
        const text = decoder.write(buffer);
        if (text.includes("\u0003")) {
          done();
          reject(new Error("cancelled"));
          return;
        }
        for (const ch of text) {
          if (ch === "\r" || ch === "\n") {
            done();
            resolve(value);
            return;
          }
          if (ch === "\b" || ch === "\u007f")
            value = Array.from(value).slice(0, -1).join("");
          else if (ch >= " ") value += ch;
        }
        if (Buffer.byteLength(value) > 1024) {
          done();
          reject(new Error("too_long"));
        }
      };
      process.stdin.on("data", data);
    });
  }
  try {
    console.log(
      "Supervised one-time local owner enrollment. Run only on the owner-controlled Windows account. No password is echoed or passed as an argument.",
    );
    const first = await secret("Owner passphrase (15+ characters): ");
    const second = await secret("Repeat passphrase: ");
    if (first !== second) throw new Error("mismatch");
    const args = [
      "dist-electron/rate-owner-setup.js",
      ...(process.argv.includes("--dev") ? ["--dev"] : []),
    ];
    const child = spawn(electron, args, {
      stdio: ["pipe", "inherit", "inherit"],
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    });
    child.stdin.on("error", () => {
      process.exitCode = 1;
    });
    child.stdin.end(JSON.stringify(first));
    child.on("error", () => {
      process.exitCode = 1;
    });
    child.on("exit", (code) => {
      process.exitCode = code ?? 1;
    });
  } catch {
    console.error("Owner setup cancelled or passphrases did not match.");
    process.exitCode = 1;
  }
}
