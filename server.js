
const express = require("express");
const multer = require("multer");
const sharp = require("sharp");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { promisify } = require("util");
const { execFile } = require("child_process");

const run = promisify(execFile);
const app = express();

app.use(express.static("public"));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 2
  }
});

app.post("/api/build", upload.fields([
  { name: "html", maxCount: 1 },
  { name: "logo", maxCount: 1 }
]), async (req, res) => {
  let dir;

  try {
    const html = req.files?.html?.[0];
    const logo = req.files?.logo?.[0];

    if (!html || !logo) {
      throw new Error("HTML ও Logo দুটোই আপলোড করুন।");
    }

    if (!/\.(html|htm)$/i.test(html.originalname)) {
      throw new Error("শুধু HTML ফাইল গ্রহণ করা হবে।");
    }

    if (!["image/png", "image/jpeg", "image/webp"].includes(logo.mimetype)) {
      throw new Error("PNG, JPG অথবা WEBP Logo দিন।");
    }

    const appName = String(req.body.appName || "").trim();
    const appId = String(req.body.packageName || "").trim();

    if (!appName || appName.length > 40) {
      throw new Error("সঠিক App Name লিখুন।");
    }

    if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(appId)) {
      throw new Error("সঠিক Package Name লিখুন।");
    }

    dir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "rakibul-apk-")
    );

    const projectPackage = {
      name: "rakibul-generated-app",
      version: "1.0.0",
      private: true,
      dependencies: {
        "@capacitor/core": "^7.0.0",
        "@capacitor/cli": "^7.0.0",
        "@capacitor/android": "^7.0.0"
      }
    };

    await fs.promises.writeFile(
      path.join(dir, "package.json"),
      JSON.stringify(projectPackage, null, 2)
    );

    const webDir = path.join(dir, "www");
    await fs.promises.mkdir(webDir);

    await fs.promises.writeFile(
      path.join(webDir, "index.html"),
      Buffer.from(html.buffer, html.byteOffset, html.byteLength)
    );

    const config = {
      appId,
      appName,
      webDir: "www"
    };

    await fs.promises.writeFile(
      path.join(dir, "capacitor.config.json"),
      JSON.stringify(config, null, 2)
    );

    await run("npm", ["install", "--no-audit", "--no-fund"], {
      cwd: dir,
      timeout: 300000
    });

    await run("npx", ["cap", "add", "android"], {
      cwd: dir,
      timeout: 180000
    });

    const resDir = path.join(
      dir, "android/app/src/main/res"
    );

    const iconSizes = {
      "mipmap-mdpi": 48,
      "mipmap-hdpi": 72,
      "mipmap-xhdpi": 96,
      "mipmap-xxhdpi": 144,
      "mipmap-xxxhdpi": 192
    };

    for (const [folder, size] of Object.entries(iconSizes)) {
      const target = path.join(resDir, folder);
      await fs.promises.mkdir(target, { recursive: true });

      const png = await sharp(logo.buffer)
        .resize(size, size, { fit: "contain" })
        .png()
        .toBuffer();

      await fs.promises.writeFile(
        path.join(target, "ic_launcher.png"), png
      );

      await fs.promises.writeFile(
        path.join(target, "ic_launcher_round.png"), png
      );
    }

    const adaptive = path.join(resDir, "mipmap-anydpi-v26");

    if (fs.existsSync(adaptive)) {
      for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
        const file = path.join(adaptive, name);
        if (fs.existsSync(file)) {
          await fs.promises.unlink(file);
        }
      }
    }

    await run("npx", ["cap", "sync", "android"], {
      cwd: dir,
      timeout: 180000
    });

    const androidDir = path.join(dir, "android");
    const gradle = path.join(androidDir, "gradlew");

    await fs.promises.chmod(gradle, 0o755);

    await run(gradle, ["assembleDebug"], {
      cwd: androidDir,
      timeout: 600000,
      maxBuffer: 10 * 1024 * 1024
    });

    const apk = path.join(
      androidDir,
      "app/build/outputs/apk/debug/app-debug.apk"
    );

    await fs.promises.access(apk);

    res.download(apk, "Editing-By-Rakibul.apk", async () => {
      await fs.promises.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    });

  } catch (error) {
    console.error(error);

    if (!res.headersSent) {
      res.status(500).json({
        error: "Build ব্যর্থ হয়েছে। সার্ভারের Build Log পরীক্ষা করুন।"
      });
    }

    if (dir) {
      await fs.promises.rm(dir, {
        recursive: true,
        force: true
      }).catch(() => {});
    }
  }
});

app.listen(process.env.PORT || 3000, () => {
  console.log("Editing by Rakibul APK Server Running");
});
  
