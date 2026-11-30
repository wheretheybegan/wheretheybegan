import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");

const BLURB =
  "In April 2000, Tom Brady was so embarrassed by the NFL Draft that he left his parents' house while six other quarterbacks heard their names. He went 199th.";

const FILM_TITLES = [
  null,
  "Michael Jordan Was Told He Wasn't Good Enough. He Never Forgot.",
  "Elon Musk Had One Launch Left. Here's Where He Began.",
  "Lionel Messi: At 39 He Said Goodbye. At 10, He'd Almost Stopped Growing.",
  "Cristiano Ronaldo's Heart Almost Ended It at 15",
  "Kobe Bryant Airballed Four Times at Eighteen",
  "NVIDIA Had Thirty Days of Cash",
  "Apple Fired Steve Jobs at Thirty",
  "WhatsApp: The Line That Didn't Work",
  "Phil Knight: The Frozen Account and the Trunk",
  "Rolex: The Orphan Who Put a Watch on the Wrist",
];

const ALLOWED_VIDEO_IDS = new Set([
  "RoS4hstMQfM",
  "TrY8zHcJ-D8",
  "h-3635Wa0k0",
  "_ecz5pHehWM",
  "JZvXA8UB8i0",
  "7ntXWs8umh8",
  "yWWwHRLpoWc",
  "MFi8pgtSnTY",
  "T7FnUw4rOVw",
  "F-bqobodK14",
  "y1bq2K5k6ic",
]);

const SHORT_CACHE = "public, max-age=0, s-maxage=300, must-revalidate";

function fail(message) {
  throw new Error(message);
}

function readTitle() {
  const raw = readFileSync(join(root, "featured-title.txt"), "utf8").replace(/^\uFEFF/, "");
  const title = raw.trim();
  if (!title || /[\r\n]/.test(title)) {
    fail("featured-title.txt must contain exactly one title line");
  }
  return title;
}

function escapeHtmlText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtmlAttr(value) {
  return escapeHtmlText(value).replace(/"/g, "&quot;");
}

function escapeXml(value) {
  return escapeHtmlText(value);
}

function escapeJson(value) {
  return JSON.stringify(value).slice(1, -1);
}

function decodeXml(value) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function applyTitle(text, title) {
  return text
    .split("__FEATURED_TITLE_TEXT__").join(escapeHtmlText(title))
    .split("__FEATURED_TITLE_ATTR__").join(escapeHtmlAttr(title))
    .split("__FEATURED_TITLE_JSON__").join(escapeJson(title))
    .split("__FEATURED_TITLE_XML__").join(escapeXml(title));
}

function assertWellFormedXml(xml) {
  const tokens = xml.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/[A-Za-z0-9:_-]+>|<([A-Za-z0-9:_-]+)(\s[^<>]*?)?\s*\/?>/g);
  if (!tokens) fail("sitemap.xml has no tags");
  const stack = [];
  for (const token of tokens) {
    if (token.startsWith("<?") || token.startsWith("<!--")) continue;
    if (token.startsWith("</")) {
      const name = token.slice(2, -1);
      const open = stack.pop();
      if (open !== name) fail(`sitemap.xml tag mismatch: </${name}> after <${open}>`);
      continue;
    }
    const name = token.match(/^<([A-Za-z0-9:_-]+)/)[1];
    if (token.endsWith("/>")) continue;
    stack.push(name);
  }
  if (stack.length) fail(`sitemap.xml has unclosed tags: ${stack.join(", ")}`);
}

function pngSize(bytes, label) {
  const sig = "89504e470d0a1a0a";
  if (bytes.subarray(0, 8).toString("hex") !== sig) fail(`${label} is not a PNG`);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

function assertIco(bytes) {
  if (bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) fail("favicon.ico is not an ICO");
  const count = bytes.readUInt16LE(4);
  if (count !== 3) fail(`favicon.ico should contain 3 images, found ${count}`);
  const sizes = [];
  for (let i = 0; i < count; i += 1) {
    const width = bytes[6 + i * 16] || 256;
    const height = bytes[7 + i * 16] || 256;
    sizes.push(`${width}x${height}`);
  }
  const expected = ["16x16", "32x32", "48x48"];
  if (sizes.join(",") !== expected.join(",")) {
    fail(`favicon.ico sizes ${sizes.join(", ")} !== ${expected.join(", ")}`);
  }
}

function assertCustomHeaders() {
  const yml = readFileSync(join(root, "customHttp.yml"), "utf8");
  const required = ["/", "/index.html", "/404.html", "/sitemap.xml", "/robots.txt", "/styles.css"];
  for (const pattern of required) {
    if (!yml.includes(`pattern: '${pattern}'`)) {
      fail(`customHttp.yml is missing pattern ${pattern}`);
    }
  }
  if (!yml.includes(SHORT_CACHE)) fail("customHttp.yml is missing the short Cache-Control value");
  if (!yml.includes("public, max-age=3600")) fail("customHttp.yml is missing the asset Cache-Control value");
  if (yml.includes("applications:")) {
    fail("customHttp.yml must stay in the single-app format; this repo is not a monorepo");
  }
}

function collapse(value) {
  return value.replace(/\s+/g, " ").trim();
}

function publish() {
  const title = readTitle();
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist);

  const html = applyTitle(readFileSync(join(root, "index.html"), "utf8"), title);
  const sitemap = applyTitle(readFileSync(join(root, "sitemap.xml"), "utf8"), title);
  writeFileSync(join(dist, "index.html"), html);
  writeFileSync(join(dist, "sitemap.xml"), sitemap);

  for (const file of [
    "styles.css",
    "robots.txt",
    "404.html",
    "favicon.ico",
    "favicon-32.png",
    "apple-touch-icon.png",
    "18e9d492f3915e560d3b4261a7d72edb.txt",
  ]) {
    cpSync(join(root, file), join(dist, file));
  }

  for (const token of ["__FEATURED_TITLE_TEXT__", "__FEATURED_TITLE_ATTR__", "__FEATURED_TITLE_JSON__", "__FEATURED_TITLE_XML__"]) {
    if (html.includes(token) || sitemap.includes(token)) fail(`token ${token} was not replaced`);
  }
  if (html.includes(title) === false) fail("built index.html is missing the featured title");

  const ogAlt = html.match(/property="og:image:alt" content="([^"]*)"/);
  const twAlt = html.match(/name="twitter:image:alt" content="([^"]*)"/);
  const iframe = html.match(/src="https:\/\/www\.youtube\.com\/embed\/RoS4hstMQfM"\s+title="([^"]*)"/);
  const hero = html.match(/id="featured-film-title" class="featured-title">\s*([\s\S]*?)\s*<span class="featured-duration">· 9:10<\/span>/);
  const blurb = html.match(/class="featured-blurb">\s*([\s\S]*?)\s*<\/p>/);
  const listTitles = [...html.matchAll(/<span class="film-list-title">([^<]*)<\/span>/g)].map((match) => match[1]);
  for (const [label, found] of [
    ["og:image:alt", ogAlt?.[1]],
    ["twitter:image:alt", twAlt?.[1]],
    ["iframe title", iframe?.[1]],
    ["hero title", hero?.[1]?.trim()],
    ["first film row", listTitles[0]],
  ]) {
    if (found !== title) fail(`${label} is ${JSON.stringify(found)}, not the featured title`);
  }
  if (collapse(blurb?.[1] ?? "") !== BLURB) fail("hero blurb does not match the Brady blurb");
  if (!html.includes('property="og:image" content="https://i.ytimg.com/vi/RoS4hstMQfM/maxresdefault.jpg"')) {
    fail("og:image is not the Brady maxres thumbnail");
  }
  if (!html.includes('property="og:image:width" content="1280"') || !html.includes('property="og:image:height" content="720"')) {
    fail("og:image dimensions must be 1280 by 720");
  }
  if (!html.includes('name="twitter:image" content="https://i.ytimg.com/vi/RoS4hstMQfM/maxresdefault.jpg"')) {
    fail("twitter:image is not the Brady maxres thumbnail");
  }
  if (listTitles.length !== 11) fail(`expected 11 film rows, found ${listTitles.length}`);
  for (let i = 1; i < FILM_TITLES.length; i += 1) {
    if (listTitles[i] !== FILM_TITLES[i]) fail(`film row ${i + 1} changed: ${listTitles[i]}`);
  }

  const jsonMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!jsonMatch) fail("JSON-LD script is missing");
  let graph;
  try {
    graph = JSON.parse(jsonMatch[1]);
  } catch (error) {
    fail(`JSON-LD did not parse: ${error.message}`);
  }
  const videos = graph["@graph"].filter((node) => node["@type"] === "VideoObject");
  if (videos.length !== 11) fail(`expected 11 VideoObjects, found ${videos.length}`);
  const brady = videos[0];
  if (brady.name !== title) fail("JSON-LD name is not the featured title");
  if (brady.description !== BLURB) fail("JSON-LD description is not the Brady blurb");
  if (brady.duration !== "PT9M10S") fail("JSON-LD duration must be PT9M10S");
  if (brady.embedUrl !== "https://www.youtube.com/embed/RoS4hstMQfM") fail("JSON-LD embedUrl mismatch");
  if (brady.contentUrl !== "https://www.youtube.com/watch?v=RoS4hstMQfM") fail("JSON-LD contentUrl mismatch");
  if (brady.url !== "https://www.youtube.com/watch?v=RoS4hstMQfM") fail("JSON-LD url mismatch");
  if (brady.uploadDate !== "2026-11-26T10:00:00-05:00") fail("JSON-LD uploadDate mismatch");
  const thumbs = Array.isArray(brady.thumbnailUrl) ? brady.thumbnailUrl : [brady.thumbnailUrl];
  if (thumbs[0] !== "https://i.ytimg.com/vi/RoS4hstMQfM/maxresdefault.jpg") {
    fail("JSON-LD thumbnailUrl must start with maxresdefault");
  }
  if (videos[1].name !== FILM_TITLES[1]) fail("Jordan VideoObject was not kept");

  assertWellFormedXml(sitemap);
  const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);
  if (locs.length !== 1 || locs[0] !== "https://wheretheybegan.com/") {
    fail("sitemap.xml must have a single loc of https://wheretheybegan.com/");
  }
  const blocks = [...sitemap.matchAll(/<video:video>([\s\S]*?)<\/video:video>/g)].map((match) => match[1]);
  if (blocks.length !== 11) fail(`sitemap.xml must have 11 videos, found ${blocks.length}`);
  const firstTitle = decodeXml(blocks[0].match(/<video:title>([^<]*)<\/video:title>/)[1]);
  const firstDescription = decodeXml(blocks[0].match(/<video:description>([^<]*)<\/video:description>/)[1]);
  const firstDuration = blocks[0].match(/<video:duration>([^<]*)<\/video:duration>/)[1];
  const firstPlayer = blocks[0].match(/<video:player_loc>([^<]*)<\/video:player_loc>/)[1];
  const firstThumb = blocks[0].match(/<video:thumbnail_loc>([^<]*)<\/video:thumbnail_loc>/)[1];
  const firstPublished = blocks[0].match(/<video:publication_date>([^<]*)<\/video:publication_date>/)[1];
  if (firstTitle !== title) fail("sitemap title is not the featured title");
  if (firstDescription !== BLURB) fail("sitemap description is not the Brady blurb");
  if (firstDuration !== "550") fail("sitemap duration must be 550 seconds");
  if (firstPlayer !== "https://www.youtube.com/embed/RoS4hstMQfM") fail("sitemap player mismatch");
  if (firstThumb !== "https://i.ytimg.com/vi/RoS4hstMQfM/maxresdefault.jpg") fail("sitemap thumbnail mismatch");
  if (firstPublished !== "2026-11-26T10:00:00-05:00") fail("sitemap publication_date mismatch");
  if (!blocks[1].includes(FILM_TITLES[1])) fail("Jordan sitemap entry was not kept");

  const ids = new Set([...`${html}\n${sitemap}`.matchAll(/(?:embed\/|watch\?v=|\/vi\/)([A-Za-z0-9_-]{11})/g)].map((match) => match[1]));
  for (const id of ids) {
    if (!ALLOWED_VIDEO_IDS.has(id)) fail(`unexpected video id ${id}`);
  }
  if (!ids.has("RoS4hstMQfM")) fail("Brady video id is missing from the build");

  const page = readFileSync(join(dist, "404.html"), "utf8");
  if (!page.includes("Page not found")) fail("404.html is missing its heading");
  if (!page.includes('href="/styles.css"')) fail("404.html must load site styles from the site root");
  if (!page.includes("https://wheretheybegan.com/")) fail("404.html must link home");
  if (!page.includes("https://www.youtube.com/@wheretheybegan?sub_confirmation=1")) {
    fail("404.html must keep the Subscribe link");
  }

  const css = readFileSync(join(dist, "styles.css"), "utf8");
  if (css.includes("Inter")) fail('styles.css still names "Inter"');
  if (!css.includes('"Helvetica Neue", Arial, sans-serif')) {
    fail("styles.css is missing the Helvetica Neue font stack");
  }

  const built = `${html}\n${sitemap}\n${page}\n${css}`;
  const retiredTitle = ["Left", "Off", "the", "List"].join(" ");
  if (built.includes(retiredTitle)) fail("built site contains a retired featured title");

  assertIco(readFileSync(join(dist, "favicon.ico")));
  const icon32 = pngSize(readFileSync(join(dist, "favicon-32.png")), "favicon-32.png");
  const apple = pngSize(readFileSync(join(dist, "apple-touch-icon.png")), "apple-touch-icon.png");
  if (icon32.width !== 32 || icon32.height !== 32) fail("favicon-32.png must be 32x32");
  if (apple.width !== 180 || apple.height !== 180) fail("apple-touch-icon.png must be 180x180");
  assertCustomHeaders();
}

publish();
