import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import z from "@deepseek-ai/schemastery";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { BlockAssembler, createUserMessage } from "@deepseek-ai/dsh-llm";

const name = "dsh-finance-workbench";
const ROUTE = "/finance-workbench";
const PLUGIN_ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGIN_PARENT = fileURLToPath(new URL("../../", import.meta.url));
const DSH_DOCS_ROOT = join(process.env.DSH_HOME || join(homedir(), ".dsh"), "docs", "finance-workbench");
const DEFAULT_ROOT =
  [PLUGIN_PARENT, PLUGIN_ROOT, DSH_DOCS_ROOT].find((dir) => existsSync(join(dir, "index.html"))) || DSH_DOCS_ROOT;
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 15 * 1000;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_QUERIES = 4;
const SNAPSHOT_HEADER = [
  "// 岗位快照数据：由 dsh-finance-workbench 插件维护（自动刷新 / 手动刷新）。",
  "// 规范：只收录联网检索来源中真实存在的岗位，禁止编造；无真实链接不收录。",
  "// 刷新时会自动更新 SNAPSHOT_META.queryDate / queryTime 与 refreshedAt。",
  "",
].join("\n");

const inject = ["webServer", "tools", "systemPrompt", "web", "llm", "agentDefaultModel"];

const Config = z.object({
  root: z.string().default("").description("工作台目录（index.html 与 job-snapshot.js 所在目录）；留空则用环境变量 DSH_FINANCE_WORKBENCH_DIR 或插件上级目录。"),
  autoRefresh: z.boolean().default(true).description("是否定时检查并自动刷新过期的岗位快照。"),
  autoRefreshHours: z.number().default(24).description("快照超过多少小时视为过期并自动刷新。"),
  queries: z.array(z.string()).default([]).description("固定检索词数组；留空则从快照 meta.keywords 推导。"),
  maxSources: z.number().default(30).description("每轮刷新最多使用的检索来源数。"),
  maxJobs: z.number().default(30).description("快照最多保留的岗位数。"),
});

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function localDateStamp(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function localTimeStamp(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function normalizeUrl(value) {
  const raw = String(value ?? "").trim();
  try {
    const url = new URL(raw);
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return raw.replace(/\/$/, "");
  }
}

function verdictFor(score) {
  if (score >= 85) return "冲刺";
  if (score >= 70) return "匹配";
  if (score >= 55) return "有差距";
  return "不建议";
}

function escapeControlCharsInStrings(source) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of source) {
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === "\n") {
        out += "\\n";
        continue;
      }
      if (ch === "\r") {
        out += "\\r";
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        out += `\\u${code.toString(16).padStart(4, "0")}`;
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function balancedJsonSlice(source, start) {
  const open = source[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

function repairJsonCandidate(candidate) {
  let fixed = escapeControlCharsInStrings(candidate);
  fixed = fixed.replace(/,\s*([}\]])/g, "$1");
  return fixed;
}

function parseJsonLoose(text) {
  let source = String(text ?? "").replace(/^\uFEFF/, "").trim();
  const fenced = source.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fenced && fenced[1] && fenced[1].trim()) source = fenced[1].trim();
  const attempts = new Set([source]);
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch !== "{" && ch !== "[") continue;
    const slice = balancedJsonSlice(source, i);
    if (slice) attempts.add(slice);
  }
  const objectStart = source.indexOf("{");
  const objectEnd = source.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) attempts.add(source.slice(objectStart, objectEnd + 1));
  const arrayStart = source.indexOf("[");
  const arrayEnd = source.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) attempts.add(source.slice(arrayStart, arrayEnd + 1));
  for (const attempt of attempts) {
    for (const candidate of [attempt, repairJsonCandidate(attempt)]) {
      try {
        return JSON.parse(candidate);
      } catch {
        /* try next candidate */
      }
    }
  }
  throw new Error("无法解析为 JSON");
}

function isTrustedHost(host) {
  if (!host || typeof host !== "string") return false;
  let hostname = host.trim();
  if (hostname.startsWith("[")) {
    const end = hostname.indexOf("]");
    if (end > 0) hostname = hostname.slice(1, end);
  } else {
    hostname = hostname.split(":")[0];
  }
  hostname = hostname.toLowerCase();
  if (!hostname) return false;
  if (hostname === "localhost" || hostname === "localhost." || hostname.endsWith(".local")) return true;
  if (hostname === "127.0.0.1" || hostname === "::1" || hostname.startsWith("127.")) return true;
  if (hostname.startsWith("10.") || hostname.startsWith("192.168.")) return true;
  const match = hostname.match(/^172\.(\d+)\./);
  if (match) {
    const octet = Number(match[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  return false;
}

function fileTypeFor(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".ico")) return "image/x-icon";
  return "application/octet-stream";
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        rejectBody(httpError(413, "BODY_TOO_LARGE", "请求体过大（上限 512KB）"));
        req.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolveBody({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolveBody(parsed && typeof parsed === "object" ? parsed : {});
      } catch {
        rejectBody(httpError(400, "BAD_JSON", "请求体不是合法的 JSON"));
      }
    });
    req.on("error", (error) => {
      rejectBody(httpError(400, "BAD_REQUEST", error?.message || "请求读取失败"));
    });
  });
}

function apply(ctx, config) {
  const root = resolve(
    String(config.root || "").trim() ||
      process.env.DSH_FINANCE_WORKBENCH_DIR ||
      DEFAULT_ROOT
  );
  const autoRefreshEnabled = config.autoRefresh !== false;
  const autoRefreshHours = Math.min(24 * 30, Math.max(1, Number(config.autoRefreshHours) || 24));
  const maxSources = Math.min(60, Math.max(5, Math.round(Number(config.maxSources) || 30)));
  const maxJobs = Math.min(60, Math.max(5, Math.round(Number(config.maxJobs) || 30)));
  const configuredQueries = Array.isArray(config.queries)
    ? config.queries.map((q) => String(q ?? "").trim()).filter(Boolean).slice(0, MAX_QUERIES)
    : [];

  const state = {
    refreshing: false,
    nextCheckAt: null,
    lastRefresh: null,
    lastError: null,
  };

  const snapshotPath = () => join(root, "job-snapshot.js");

  function readSnapshot() {
    const file = snapshotPath();
    if (!existsSync(file)) {
      throw httpError(500, "SNAPSHOT_MISSING", `找不到岗位快照文件：${file}`);
    }
    const source = readFileSync(file, "utf8");
    const sandbox = { result: null };
    try {
      vm.runInNewContext(
        `${source}\n;result = { meta: SNAPSHOT_META, jobs: SNAPSHOT };`,
        sandbox,
        { filename: "job-snapshot.js", timeout: 1000 }
      );
    } catch (error) {
      throw httpError(500, "SNAPSHOT_INVALID", `岗位快照文件解析失败：${error?.message || error}`);
    }
    const result = sandbox.result;
    const meta = result && result.meta && typeof result.meta === "object" ? result.meta : {};
    const jobs = result && Array.isArray(result.jobs) ? result.jobs.filter((job) => job && typeof job === "object") : [];
    return { meta, jobs, path: file };
  }

  function writeSnapshot(meta, jobs) {
    const file = snapshotPath();
    mkdirSync(root, { recursive: true });
    if (existsSync(file)) {
      try {
        copyFileSync(file, join(root, "job-snapshot.backup.js"));
      } catch (error) {
        console.warn("[dsh-finance-workbench] backup failed:", error);
      }
    }
    const body = `${SNAPSHOT_HEADER}const SNAPSHOT_META = ${JSON.stringify(meta, null, 2)};\n\nconst SNAPSHOT = ${JSON.stringify(jobs, null, 2)};\n`;
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, body, "utf8");
    renameSync(tmp, file);
  }

  function snapshotTimestamp(meta) {
    if (meta && typeof meta.refreshedAt === "string") {
      const parsed = Date.parse(meta.refreshedAt);
      if (Number.isFinite(parsed)) return parsed;
    }
    if (meta && typeof meta.queryDate === "string") {
      const time = typeof meta.queryTime === "string" && /^\d{1,2}:\d{2}$/.test(meta.queryTime) ? meta.queryTime : "00:00";
      const parsed = Date.parse(`${meta.queryDate}T${time}:00`);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  function isStale(meta) {
    const timestamp = snapshotTimestamp(meta);
    return !timestamp || Date.now() - timestamp >= autoRefreshHours * 3600 * 1000;
  }

  function currentAi() {
    const dm = ctx.get("agentDefaultModel");
    const llm = ctx.get("llm");
    let selection = null;
    try {
      selection = dm && typeof dm.currentSelection === "function" ? dm.currentSelection() : null;
    } catch (error) {
      return { available: false, provider: null, model: null, error: `读取默认模型失败：${error?.message || error}` };
    }
    const provider = selection && typeof selection.provider === "string" ? selection.provider : "";
    const model = selection && typeof selection.model === "string" ? selection.model : "";
    if (!provider || !model) {
      return { available: false, provider: provider || null, model: model || null, error: "尚未配置默认模型（请在 DSH 设置 → 模型中选择）" };
    }
    if (!llm || typeof llm.stream !== "function") {
      return { available: false, provider, model, error: "LLM 服务不可用" };
    }
    return { available: true, provider, model, error: null };
  }

  async function callLlm({ system, prompt, maxTokens = 4096, temperature = 0.2 }) {
    const ai = currentAi();
    if (!ai.available) throw httpError(503, "AI_UNAVAILABLE", ai.error || "AI 模型未就绪");
    const llm = ctx.get("llm");
    const messages = [
      createUserMessage({
        content: [{ type: "text", text: prompt }],
        source: { kind: "plugin", plugin: name },
      }),
    ];
    const assembler = new BlockAssembler();
    try {
      for await (const chunk of llm.stream({
        provider: ai.provider,
        model: ai.model,
        messages,
        system,
        maxTokens,
        temperature,
      })) {
        assembler.push(chunk);
      }
    } catch (error) {
      throw httpError(502, "AI_REQUEST_FAILED", error?.message || "AI 调用失败");
    }
    const finish = assembler.finish;
    if (finish && finish.kind !== "stop") {
      if (finish.kind === "error" || finish.kind === "aborted") {
        const failure = finish.failure || {};
        throw httpError(
          finish.kind === "aborted" ? 499 : 502,
          finish.kind === "aborted" ? "AI_ABORTED" : "AI_FAILED",
          failure.message || `AI 调用异常结束（${finish.kind}）`
        );
      }
      if (finish.kind === "max-tokens") {
        throw httpError(502, "AI_TRUNCATED", "AI 输出达到长度上限被截断，请重试或缩短输入");
      }
      throw httpError(502, "AI_UNEXPECTED_FINISH", `AI 调用异常结束：${finish.kind}`);
    }
    const text = assembler
      .blocks()
      .filter((block) => block && block.type === "text")
      .map((block) => block.text || "")
      .join("")
      .trim();
    if (!text) throw httpError(502, "AI_EMPTY", "AI 没有返回内容");
    return { text, provider: ai.provider, model: ai.model };
  }

  function augmentQuery(raw, year) {
    let query = String(raw ?? "").trim();
    if (!query) return "";
    if (!/招聘|校招|社招/.test(query)) query += " 招聘";
    if (!/20\d{2}/.test(query)) query += ` ${year}`;
    return query;
  }

  function buildQueryPlan(queriesInput, keywordsInput, meta) {
    const year = String(new Date().getFullYear());
    let list = [];
    if (Array.isArray(queriesInput)) {
      list = queriesInput.map((q) => String(q ?? "").trim()).filter(Boolean);
    }
    if (!list.length && configuredQueries.length) list = [...configuredQueries];
    if (!list.length && typeof keywordsInput === "string" && keywordsInput.trim()) {
      list = keywordsInput.split(/[\/｜|]/).map((part) => part.trim()).filter(Boolean);
    }
    if (!list.length && meta && Array.isArray(meta.refreshQueries)) {
      list = meta.refreshQueries.map((q) => String(q ?? "").trim()).filter(Boolean);
    }
    if (!list.length && meta && typeof meta.keywords === "string") {
      list = meta.keywords.split(/[\/｜|]/).map((part) => part.trim()).filter(Boolean);
    }
    if (!list.length) list = ["金融 招聘"];
    const queries = [...new Set(list.map((q) => augmentQuery(q, year)).filter(Boolean))].slice(0, MAX_QUERIES);
    const keywords =
      typeof keywordsInput === "string" && keywordsInput.trim()
        ? cleanText(keywordsInput, 200)
        : queries.join(" / ").slice(0, 200);
    return { queries, keywords };
  }

  function cleanJobItem(item, sourceByUrl) {
    if (!item || typeof item !== "object") return null;
    const link = cleanText(item.link, 500);
    if (!/^https?:\/\//i.test(link)) return null;
    const source = sourceByUrl.get(normalizeUrl(link));
    if (!source) return null;
    const org = cleanText(item.org, 100);
    const role = cleanText(item.role, 100);
    if (!org || !role) return null;
    if (/^(未标明|未说明|未知|不详|未提供|未披露|暂无|待定|不明)/.test(org)) return null;
    if (/^(未标明|未说明|未知|不详|未提供|未披露|暂无|待定|不明)/.test(role)) return null;
    let src = cleanText(item.src, 80);
    if (!src) {
      try {
        src = new URL(link).hostname.replace(/^www\./, "");
      } catch {
        src = "联网检索";
      }
    }
    const optional = (value, max, fallback) => {
      const text = cleanText(value, max);
      if (!text || /^(未标明|未注明|未标注|未说明|未知|不详|未提供|未披露|暂无|待定|不明|详见原帖)$/.test(text)) return fallback;
      return text;
    };
    return {
      org,
      role,
      line: optional(item.line, 40, "未分类"),
      city: optional(item.city, 40, "—"),
      salary: optional(item.salary, 40, "面议"),
      status: item.status === "往期/已截止" ? "往期/已截止" : "在招",
      pub: optional(item.pub, 60, "近期活跃"),
      req: optional(item.req, 400, "详见原帖"),
      src,
      link,
    };
  }

  function parseSearchQueries(input) {
    let list = [];
    if (Array.isArray(input)) {
      list = input.map((value) => String(value ?? "").trim());
    } else if (typeof input === "string") {
      list = input.split(/\r?\n/).map((value) => value.trim());
    }
    return [...new Set(list.filter(Boolean).map((value) => cleanText(value, 120)))].slice(0, MAX_QUERIES);
  }

  async function searchAndExtract(queries, { emptyMessage = "本轮检索未能从来源中提取到带真实链接的岗位" } = {}) {
    const web = ctx.get("web");
    if (!web || typeof web.search !== "function") {
      throw httpError(503, "WEB_UNAVAILABLE", "联网检索服务不可用（ctx.web 未就绪）");
    }
    const settled = await Promise.allSettled(
      queries.map((query) => web.search({ query, maxResults: 8 }))
    );
    const sources = [];
    const seen = new Set();
    const searchErrors = [];
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        searchErrors.push(outcome.reason?.message || String(outcome.reason));
        continue;
      }
      const list = Array.isArray(outcome.value?.sources) ? outcome.value.sources : [];
      for (const source of list) {
        if (!source || typeof source.url !== "string") continue;
        const link = source.url.trim();
        if (!/^https?:\/\//i.test(link)) continue;
        const key = normalizeUrl(link);
        if (seen.has(key)) continue;
        seen.add(key);
        sources.push({
          url: link,
          title: cleanText(source.title, 200),
          snippet: cleanText(source.snippet, 400),
          publishedAt: cleanText(source.publishedAt, 60),
        });
        if (sources.length >= maxSources) break;
      }
      if (sources.length >= maxSources) break;
    }
    if (!sources.length) {
      throw httpError(502, "WEB_NO_RESULTS", `联网检索没有返回有效来源${searchErrors.length ? "：" + searchErrors[0] : ""}`);
    }
    const sourceByUrl = new Map(sources.map((source) => [normalizeUrl(source.url), source]));
    const system = [
      "你是一名严谨的招聘信息整理助手。",
      "只允许依据给定检索来源中的事实提取岗位，禁止编造机构、岗位、城市、薪资、要求或链接。",
      "只输出一个 JSON 对象，不要输出 Markdown 代码块或任何解释文字。",
      "输出必须是严格合法 JSON：所有键和字符串使用双引号；字符串内部不得出现未转义换行；不要尾随逗号。",
    ].join("\n");
    const buildPrompt = (jobLimit, sourceLimit) => {
      const sourceText = sources
        .slice(0, sourceLimit)
        .map((source, index) => `[${index + 1}] 标题：${source.title || "（无标题）"}\n链接：${source.url}\n摘要：${source.snippet || "（无摘要）"}\n发布时间：${source.publishedAt || "未知"}`)
        .join("\n\n");
      return [
        "请从下面联网检索来源中提取招聘岗位，输出严格 JSON：",
        "{\"jobs\":[{\"org\":\"机构名称\",\"role\":\"岗位名称\",\"line\":\"条线/方向，如财富管理/投行/研究/金融科技/技术研发\",\"city\":\"城市\",\"salary\":\"薪资或面议\",\"status\":\"在招或往期/已截止\",\"pub\":\"发布时间或近期活跃\",\"req\":\"核心要求，40-80字\",\"src\":\"来源渠道名\",\"link\":\"来源链接，必须逐字复制自下方来源的链接\"}],\"summary\":\"一句话总结本轮检索\"}",
        "要求：",
        "1. 每个岗位的 link 必须逐字等于下方某个来源的链接；找不到真实来源链接的岗位不要输出。",
        "2. 优先提取明确标注 2026 年或当前仍在招聘的岗位；无法判断是否在招的填\"在招\"，明确已截止的填\"往期/已截止\"。",
        `3. 最多 ${jobLimit} 条；优先国央企、银行、券商、基金、保险、金融科技等金融相关机构，但来源中的其他真实招聘岗位也应正常提取，不要因为不属于金融行业而全部跳过。`,
        "4. 机构与岗位名称必须来自来源文本，不得推测或补全；来源未给出明确机构名称或岗位名称时跳过该条，不要用“未标明”“未知”等占位词。",
        "5. 无法判断是否在招的不要凭空写“往期/已截止”。",
        "6. 每条 req 控制在 40-80 字，避免冗长；整体输出保持精简。",
        `检索关键词：${queries.join(" | ")}`,
        `检索时间：${new Date().toISOString()}`,
        "检索来源：",
        sourceText,
      ].join("\n");
    };
    let llmResult = null;
    let raw = null;
    let firstFailure = null;
    const attempts = [
      { maxTokens: 8192, jobLimit: Math.min(maxJobs, 12), sourceLimit: sources.length },
      { maxTokens: 4096, jobLimit: Math.min(maxJobs, 4), sourceLimit: Math.min(sources.length, 12) },
    ];
    for (const attempt of attempts) {
      try {
        llmResult = await callLlm({
          system,
          prompt: buildPrompt(attempt.jobLimit, attempt.sourceLimit),
          maxTokens: attempt.maxTokens,
          temperature: 0.2,
        });
        try {
          raw = parseJsonLoose(llmResult.text);
        } catch {
          throw httpError(502, "AI_BAD_JSON", "AI 返回的岗位提取结果无法解析为 JSON，请重试");
        }
        break;
      } catch (error) {
        firstFailure = firstFailure || error;
        const message = String(error?.message || "");
        const retryable =
          error?.code === "AI_TRUNCATED" ||
          (error?.code === "AI_REQUEST_FAILED" && /max.?tokens|token.*exceed|maximum|too long|length/i.test(message));
        if (!retryable) throw error;
      }
    }
    if (!raw) throw firstFailure || httpError(502, "AI_EMPTY", "AI 没有返回内容");
    const extracted = Array.isArray(raw) ? raw : Array.isArray(raw?.jobs) ? raw.jobs : [];
    const jobs = [];
    const jobKeys = new Set();
    for (const item of extracted) {
      const job = cleanJobItem(item, sourceByUrl);
      if (!job) continue;
      const key = `${normalizeUrl(job.link)}|${job.org}|${job.role}`;
      if (jobKeys.has(key)) continue;
      jobKeys.add(key);
      jobs.push(job);
      if (jobs.length >= maxJobs) break;
    }
    if (!jobs.length) throw httpError(502, "NO_JOBS_EXTRACTED", emptyMessage);
    return { sources, jobs, summary: cleanText(raw?.summary, 400), model: llmResult.model };
  }

  async function runSearch({ query, queries } = {}) {
    const input = Array.isArray(queries) && queries.length ? queries : query;
    const list = parseSearchQueries(input);
    if (!list.length) throw httpError(400, "QUERY_REQUIRED", "请先输入检索内容（每行一条检索词）");
    const year = String(new Date().getFullYear());
    const normalized = [...new Set(list.map((item) => augmentQuery(item, year)))].slice(0, MAX_QUERIES);
    const result = await searchAndExtract(normalized, {
      emptyMessage: "本轮检索未能从来源中提取到带真实链接的岗位，请调整检索词后重试",
    });
    const now = new Date();
    return {
      ok: true,
      query: normalized.join("\n"),
      queries: normalized,
      summary: result.summary,
      jobs: result.jobs,
      sourceCount: result.sources.length,
      model: result.model,
      searchedAt: now.toISOString(),
      searchedDate: localDateStamp(now),
      searchedTime: localTimeStamp(now),
    };
  }

  async function runRefresh({ queries, keywords, trigger = "manual" } = {}) {
    if (state.refreshing) throw httpError(409, "REFRESH_IN_PROGRESS", "岗位快照正在刷新中，请稍候");
    state.refreshing = true;
    try {
      const { meta: oldMeta, jobs: oldJobs } = readSnapshot();
      const plan = buildQueryPlan(queries, keywords, oldMeta);
      const { sources, jobs: newJobs, summary, model } = await searchAndExtract(plan.queries, {
        emptyMessage: "本轮检索未能从来源中提取到带真实链接的岗位，已保留原快照",
      });
      const newLinkKeys = new Set(newJobs.map((job) => normalizeUrl(job.link)));
      const newPairKeys = new Set(newJobs.map((job) => `${job.org}|${job.role}`));
      const keptOld = [];
      for (const old of oldJobs) {
        if (!old || typeof old !== "object") continue;
        const linkHit = old.link && newLinkKeys.has(normalizeUrl(old.link));
        const pairHit = newPairKeys.has(`${cleanText(old.org, 100)}|${cleanText(old.role, 100)}`);
        if (linkHit || pairHit) continue;
        keptOld.push({ ...old });
      }
      const closedCount = newJobs.filter((job) => job.status === "往期/已截止").length;
      const merged = [...newJobs, ...keptOld].slice(0, maxJobs);
      const now = new Date();
      const channels =
        [...new Set(merged.map((job) => job.src).filter(Boolean))].slice(0, 8).join(" / ") ||
        oldMeta.channels ||
        "DSH 联网检索";
      const meta = {
        ...oldMeta,
        queryDate: localDateStamp(now),
        queryTime: localTimeStamp(now),
        keywords: plan.keywords,
        channels,
        note: oldMeta.note || "联网检索的真实岗位快照，非实时数据，请自行核实真实性与时效性",
        refreshedAt: now.toISOString(),
        refreshTrigger: trigger,
        refreshQueries: plan.queries,
        refreshModel: model,
      };
      writeSnapshot(meta, merged);
      const stats = {
        at: now.toISOString(),
        trigger,
        model,
        queries: plan.queries,
        keywords: plan.keywords,
        sourceCount: sources.length,
        newCount: newJobs.length,
        retainedCount: keptOld.length,
        closedCount,
        total: merged.length,
      };
      state.lastRefresh = stats;
      state.lastError = null;
      return { ok: true, meta, jobs: merged, stats, summary };
    } catch (error) {
      state.lastError = {
        at: new Date().toISOString(),
        message: error?.message || String(error),
        code: typeof error?.code === "string" ? error.code : "REFRESH_FAILED",
      };
      throw error;
    } finally {
      state.refreshing = false;
    }
  }

  async function runDiagnose({ jd, resume } = {}) {
    const jdText = typeof jd === "string" ? jd.trim() : "";
    const resumeText = typeof resume === "string" ? resume.trim() : "";
    if (jdText.length < 10) throw httpError(400, "JD_REQUIRED", "请粘贴完整的目标岗位 JD");
    if (resumeText.length < 5) throw httpError(400, "RESUME_REQUIRED", "请粘贴简历要点或原文");
    const system = [
      "你是一名资深金融招聘顾问与简历诊断专家，熟悉银行、券商、基金、保险、金融科技等条线的招聘标准。",
      "你必须诚实评估：不得编造候选人简历中不存在的经历或数字。",
      "只输出一个 JSON 对象，不要输出 Markdown 代码块或任何解释文字。",
      "输出必须是严格合法 JSON：所有键和字符串使用双引号；字符串内部不得出现未转义换行；不要尾随逗号。",
    ].join("\n");
    const prompt = [
      "请对下面的金融求职简历与目标岗位 JD 做深度匹配诊断。",
      "评估维度：硬性要求（学历/证书/年限/专业）、条线能力、量化业绩证据、岗位匹配度与表达质量。",
      "评分 0-100，评分要严格、接近真实筛选标准；不足 60 分要明确指出。",
      "必须输出如下结构的 JSON：",
      "{\"score\":0,\"summary\":\"2-3句总体结论\",\"matched\":[{\"req\":\"JD要求\",\"evidence\":\"简历中的证据，缺失则说明缺失\",\"hit\":true}],\"gaps\":[{\"req\":\"未满足或偏弱的要求\",\"advice\":\"可执行的补强建议\"}],\"rewrites\":[{\"before\":\"简历原句或典型弱表达\",\"after\":\"量化改写后的表达\",\"reason\":\"改写理由\"}],\"keywords\":[\"JD关键词\"],\"risks\":[\"投递风险提醒\"]}",
      "要求：matched 至少 3 条最多 15 条；gaps 最多 10 条；rewrites 至少 2 条最多 6 条（若简历原文没有对应句子，可基于 JD 给出示范改写，但不得谎称简历已有该经历）；keywords 最多 20 个；risks 最多 8 条。",
      "再次强调：只返回一个可直接 JSON.parse 的对象，不要代码围栏、不要注释、不要前后缀文字，字符串中的换行写成\\n。",
      "输入数据（JSON）：",
      JSON.stringify({ jd: jdText.slice(0, 12000), resume: resumeText.slice(0, 12000) }),
    ].join("\n");
    const llmResult = await callLlm({ system, prompt, maxTokens: 8192, temperature: 0.2 });
    let raw;
    try {
      raw = parseJsonLoose(llmResult.text);
    } catch {
      try {
        const repairResult = await callLlm({
          system: "你是 JSON 修复器。只输出严格合法 JSON，不输出任何解释或代码块，保留原内容中的全部事实。",
          prompt: `把下面这段内容转换为一个严格合法的 JSON 对象，保留原有字段与全部内容，不要编造或删除事实：\n${llmResult.text.slice(0, 14000)}`,
          maxTokens: 6144,
          temperature: 0,
        });
        raw = parseJsonLoose(repairResult.text);
      } catch {
        throw httpError(502, "AI_BAD_JSON", "AI 返回内容无法解析为诊断结果，请重试");
      }
    }
    const score = Math.min(100, Math.max(0, Math.round(Number(raw?.score) || 0)));
    const list = (value) => (Array.isArray(value) ? value : []);
    const matched = list(raw?.matched)
      .map((item) => ({
        req: cleanText(item?.req, 160),
        evidence: cleanText(item?.evidence, 300),
        hit: Boolean(item?.hit),
      }))
      .filter((item) => item.req)
      .slice(0, 15);
    const gaps = list(raw?.gaps)
      .map((item) => ({
        req: cleanText(item?.req, 160),
        advice: cleanText(item?.advice, 300),
      }))
      .filter((item) => item.req || item.advice)
      .slice(0, 10);
    const rewrites = list(raw?.rewrites)
      .map((item) => ({
        before: cleanText(item?.before, 400),
        after: cleanText(item?.after, 400),
        reason: cleanText(item?.reason, 200),
      }))
      .filter((item) => item.before || item.after)
      .slice(0, 6);
    const keywords = [...new Set(list(raw?.keywords).map((item) => cleanText(item, 40)).filter(Boolean))].slice(0, 20);
    const risks = list(raw?.risks).map((item) => cleanText(item, 200)).filter(Boolean).slice(0, 8);
    const hitCount = matched.filter((item) => item.hit).length;
    return {
      diagnosis: {
        score,
        verdict: verdictFor(score),
        summary: cleanText(raw?.summary, 500) || "模型未给出总体结论",
        matched,
        gaps,
        rewrites,
        keywords,
        risks,
        hitCount,
        total: matched.length,
        model: llmResult.model,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  function getStatus() {
    let snapshotInfo = { ok: false };
    try {
      const { meta, jobs } = readSnapshot();
      snapshotInfo = {
        ok: true,
        meta,
        total: jobs.length,
        live: jobs.filter((job) => job.status === "在招").length,
        stale: isStale(meta),
      };
    } catch (error) {
      snapshotInfo = { ok: false, error: error?.message || String(error) };
    }
    const ai = currentAi();
    const web = ctx.get("web");
    return {
      ok: true,
      name,
      version: "1.0.6",
      root,
      route: `${ROUTE}/`,
      ai: { available: ai.available, provider: ai.provider, model: ai.model, error: ai.error },
      web: { available: Boolean(web && typeof web.search === "function") },
      autoRefresh: { enabled: autoRefreshEnabled, intervalHours: autoRefreshHours, nextCheckAt: state.nextCheckAt },
      refreshing: state.refreshing,
      lastRefresh: state.lastRefresh,
      lastError: state.lastError,
      snapshot: snapshotInfo,
    };
  }

  function getRejectionStatus(req) {
    const connection = ctx.get("connection");
    if (connection && typeof connection.requestRejection === "function") {
      try {
        const rejection = connection.requestRejection(req);
        if (rejection !== undefined) {
          if (typeof rejection === "number" && Number.isInteger(rejection) && rejection >= 400 && rejection < 600) {
            return rejection;
          }
          return rejection === 401 ? 401 : 403;
        }
      } catch {
        return 403;
      }
    }
    if (!req || !req.headers) return 403;
    const host = req.headers.host;
    if (!host || !isTrustedHost(host)) return 403;
    const site = req.headers["sec-fetch-site"];
    if (site === "cross-site" || site === "same-site") return 403;
    const origin = req.headers.origin;
    if (origin !== undefined) {
      if (origin === "null" || !origin) return 403;
      try {
        const parsed = new URL(origin);
        if (!isTrustedHost(parsed.hostname)) return 403;
        if (parsed.host && parsed.host !== host) return 403;
      } catch {
        return 403;
      }
    }
    const referer = req.headers.referer;
    if (referer !== undefined) {
      try {
        const parsed = new URL(referer);
        if (!isTrustedHost(parsed.hostname)) return 403;
        if (parsed.host && parsed.host !== host) return 403;
      } catch {
        return 403;
      }
    }
    return undefined;
  }

  function writeJson(res, status, body) {
    if (res.writableEnded) return;
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body));
  }

  function serveFile(res, file, req) {
    if (!existsSync(file)) {
      writeJson(res, 404, { ok: false, code: "FILE_NOT_FOUND", error: `文件不存在：${file}` });
      return;
    }
    const body = readFileSync(file);
    res.writeHead(200, {
      "Content-Type": fileTypeFor(file),
      "Cache-Control": "no-store",
      "Content-Length": body.length,
    });
    if (req.method === "HEAD") {
      res.end();
    } else {
      res.end(body);
    }
  }

  async function handleRequest(req, res) {
    const rejection = getRejectionStatus(req);
    if (rejection !== undefined) {
      writeJson(res, rejection, { ok: false, code: "FORBIDDEN", error: rejection === 401 ? "未登录或登录已失效" : "请求来源不受信任" });
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    const method = (req.method || "GET").toUpperCase();
    const methodNotAllowed = () => writeJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "不支持的请求方法" });
    try {
      if (pathname === ROUTE) {
        if (method !== "GET" && method !== "HEAD") return methodNotAllowed();
        res.writeHead(302, { Location: `${ROUTE}/`, "Cache-Control": "no-store" });
        res.end();
        return;
      }
      if (pathname === `${ROUTE}/` || pathname === `${ROUTE}/index.html`) {
        if (method !== "GET" && method !== "HEAD") return methodNotAllowed();
        serveFile(res, join(root, "index.html"), req);
        return;
      }
      if (pathname === `${ROUTE}/job-snapshot.js`) {
        if (method !== "GET" && method !== "HEAD") return methodNotAllowed();
        serveFile(res, join(root, "job-snapshot.js"), req);
        return;
      }
      if (pathname === `${ROUTE}/api/status`) {
        if (method !== "GET") return methodNotAllowed();
        writeJson(res, 200, getStatus());
        return;
      }
      if (pathname === `${ROUTE}/api/snapshot`) {
        if (method !== "GET") return methodNotAllowed();
        const { meta, jobs } = readSnapshot();
        writeJson(res, 200, { ok: true, meta, jobs });
        return;
      }
      if (pathname === `${ROUTE}/api/diagnose`) {
        if (method !== "POST") return methodNotAllowed();
        const body = await readJsonBody(req);
        const result = await runDiagnose(body);
        writeJson(res, 200, { ok: true, ...result });
        return;
      }
      if (pathname === `${ROUTE}/api/search`) {
        if (method !== "POST") return methodNotAllowed();
        const body = await readJsonBody(req);
        const result = await runSearch({
          query: typeof body.query === "string" ? body.query : undefined,
          queries: Array.isArray(body.queries) ? body.queries : undefined,
        });
        writeJson(res, 200, result);
        return;
      }
      if (pathname === `${ROUTE}/api/refresh`) {
        if (method !== "POST") return methodNotAllowed();
        const body = await readJsonBody(req);
        const result = await runRefresh({
          queries: body.queries,
          keywords: typeof body.keywords === "string" ? body.keywords : undefined,
          trigger: "manual",
        });
        writeJson(res, 200, result);
        return;
      }
      writeJson(res, 404, { ok: false, code: "NOT_FOUND", error: "未找到对应接口或页面" });
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const code = typeof error?.code === "string" ? error.code : "INTERNAL_ERROR";
      if (status >= 500) {
        console.error("[dsh-finance-workbench] request failed:", error);
      }
      writeJson(res, status, { ok: false, code, error: error?.message || String(error) });
    }
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: "prefix",
        path: ROUTE,
        handler: (req, res) => {
          void handleRequest(req, res);
        },
      }),
    "dsh-finance-workbench: routes"
  );

  ctx.systemPrompt.section({
    name: "tool:finance_workbench",
    order: 121,
    text: "金途工作台（dsh-finance-workbench 插件）提供 finance_workbench 工具：action=status 查看岗位快照、默认模型与自动刷新状态；action=refresh 联网检索并刷新岗位快照（可选 queries）；action=diagnose 对 JD 与简历做 AI 深度诊断（需要 jd 与 resume）。当用户询问金融岗位快照、要求刷新岗位或诊断简历与 JD 匹配度时使用该工具。",
  });

  ctx.tools.register(
    defineTool({
      name: "finance_workbench",
      description:
        "金途工作台：查看岗位快照状态（status）、联网刷新岗位快照（refresh）、对目标 JD 与简历做 AI 深度匹配诊断（diagnose）。",
      parameters: {
        action: {
          type: "string",
          required: true,
          description: "操作类型：status（状态）/ refresh（联网刷新岗位快照）/ diagnose（AI 深度诊断）。",
        },
        jd: {
          type: "string",
          description: "diagnose 时需要：目标岗位 JD 原文。",
        },
        resume: {
          type: "string",
          description: "diagnose 时需要：简历要点或原文。",
        },
        queries: {
          type: "array",
          description: "refresh 可选：自定义检索词数组（最多 4 条），覆盖默认检索词。",
          items: { type: "string" },
        },
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: true,
          properties: {
            ok: { type: "boolean" },
          },
        },
        render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
      },
      isConcurrencySafe: () => false,
      async execute(args) {
        const action = String(args?.action || "").trim();
        if (action === "status") {
          return getStatus();
        }
        if (action === "refresh") {
          const result = await runRefresh({
            queries: Array.isArray(args?.queries) ? args.queries : undefined,
            trigger: "tool",
          });
          return {
            ok: true,
            jobCount: result.jobs.length,
            liveCount: result.jobs.filter((job) => job.status === "在招").length,
            meta: result.meta,
            stats: result.stats,
          };
        }
        if (action === "diagnose") {
          const result = await runDiagnose({ jd: args?.jd, resume: args?.resume });
          return { ok: true, ...result };
        }
        throw new Error("finance_workbench: action 必须是 status、refresh 或 diagnose");
      },
    })
  );

  if (autoRefreshEnabled) {
    ctx.effect(() => {
      let bootTimer = null;
      let intervalTimer = null;
      const check = () => {
        state.nextCheckAt = new Date(Date.now() + CHECK_INTERVAL_MS).toISOString();
        if (state.refreshing) return;
        let meta;
        try {
          meta = readSnapshot().meta;
        } catch (error) {
          state.lastError = {
            at: new Date().toISOString(),
            message: error?.message || String(error),
            code: typeof error?.code === "string" ? error.code : "AUTO_CHECK_FAILED",
          };
          return;
        }
        if (!isStale(meta)) return;
        runRefresh({ trigger: "auto" }).catch((error) => {
          state.lastError = {
            at: new Date().toISOString(),
            message: error?.message || String(error),
            code: typeof error?.code === "string" ? error.code : "AUTO_REFRESH_FAILED",
          };
          console.error("[dsh-finance-workbench] auto refresh failed:", error);
        });
      };
      state.nextCheckAt = new Date(Date.now() + CHECK_INTERVAL_MS).toISOString();
      bootTimer = setTimeout(check, FIRST_CHECK_DELAY_MS);
      if (typeof bootTimer.unref === "function") bootTimer.unref();
      intervalTimer = setInterval(check, CHECK_INTERVAL_MS);
      if (typeof intervalTimer.unref === "function") intervalTimer.unref();
      return () => {
        if (bootTimer) clearTimeout(bootTimer);
        if (intervalTimer) clearInterval(intervalTimer);
      };
    }, "dsh-finance-workbench: auto refresh");
  }
}

export { apply, Config, inject, name };
