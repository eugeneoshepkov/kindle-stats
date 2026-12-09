// Records /wrapped/story as an Instagram story video (1080x1920, 30 fps, H.264) into public/, where the story
// page offers it to the phone's share sheet. Run it after a new export, then deploy: `bun run story && bun run deploy`.
// Needs Google Chrome and ffmpeg. Pass --no-build to reuse the current dist/.
import { join } from "node:path";
import { chromium } from "playwright-core";

const FPS = 30;
const SECONDS = 12;
const PORT = 4179;
const root = join(import.meta.dir, "..");
const output = join(root, "public", "wrapped-2026-story.mp4");

if (!Bun.which("ffmpeg")) {
  console.error("ffmpeg is not installed (brew install ffmpeg).");
  process.exit(1);
}

// Record from the public build, so hidden books stay out of the video just as they stay off the site.
if (!process.argv.includes("--no-build")) {
  const build = Bun.spawnSync(["bun", "run", "build:public"], { cwd: root, stdout: "inherit", stderr: "inherit" });
  if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
}

async function waitForServer(url: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ok = await fetch(url).then((response) => response.ok, () => false);
    if (ok) return;
    await Bun.sleep(200);
  }
  throw new Error(`The preview server did not answer at ${url}.`);
}

const preview = Bun.spawn(["bunx", "vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: root, stdout: "ignore", stderr: "inherit" });
const browser = await chromium.launch({ channel: "chrome" }).catch((error: Error) => {
  preview.kill();
  throw new Error(`Could not start Google Chrome: ${error.message}`);
});

try {
  const url = `http://localhost:${PORT}/wrapped/story?record`;
  await waitForServer(url);
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  await page.goto(url);
  await page.waitForSelector(".story-frame[data-ready]");
  // In record mode the page holds every animation at its start, so none has run (and dropped out of
  // getAnimations) while the covers load. The list is kept, because finished animations leave it.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    (window as unknown as { storyAnimations: Animation[] }).storyAnimations = document.getAnimations();
  });

  const ffmpeg = Bun.spawn(
    ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
      "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.2",
      "-movflags", "+faststart", output],
    { stdin: "pipe", stderr: "inherit" }
  );

  // Every animation is paused and moved to the same moment before each screenshot, so the video keeps
  // the timeline exactly, however long a screenshot takes.
  const frames = FPS * SECONDS;
  for (let frame = 0; frame < frames; frame += 1) {
    await page.evaluate(async (time) => {
      for (const animation of (window as unknown as { storyAnimations: Animation[] }).storyAnimations) {
        animation.pause();
        animation.currentTime = time;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }, (frame * 1000) / FPS);
    ffmpeg.stdin.write(await page.screenshot({ type: "png" }));
    await ffmpeg.stdin.flush();
    if (frame % FPS === 0) process.stdout.write(`\rRecording ${frame / FPS}/${SECONDS} s`);
  }
  ffmpeg.stdin.end();
  if ((await ffmpeg.exited) !== 0) throw new Error("ffmpeg could not encode the video.");
  console.log(`\rRecorded ${SECONDS} s at ${FPS} fps to ${output} (${(Bun.file(output).size / 1e6).toFixed(1)} MB).`);
} finally {
  await browser.close();
  preview.kill();
}
