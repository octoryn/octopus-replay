[English](CHANGELOG.md) | **简体中文**

# 更新日志 (Changelog)

Replay 的所有重要变更都记录于此。格式遵循
[Keep a Changelog](https://keepachangelog.com/),项目在到达 1.0 后将采用语义化版本。

## [0.2.0] — 2026-07-03

### 变更

- 规范化哈希(`stableStringify` / `canonicalHash` / `canonicalEqual` / `cloneJson`)现在来自共享的 **`octopus-evidence`** 原语,而非私有副本,使整个 Octopus 栈以完全相同的方式规范化与哈希。Replay 的公开 API 不变(这些仍从 `octopus-replay` 导出)。Replay现为**零第三方依赖** —— 唯一运行时依赖是一方的 `octopus-evidence`(其本身零依赖)。

### 修复

- 稀疏数组的空洞现在规范化为 `null`(对齐 `JSON.stringify`),不再产出畸形 JSON —— 继承自 `octopus-evidence` 的修复。仅影响退化的稀疏数组输入;所有正常转录哈希不变。

## [0.1.0] — 2026-07-03

首个公开发布。

### 新增 (Added)
- **record / replay / verify 测试台** —— `record(scenario, handler, opts?)` 运行
  处理器并捕获一份黄金 `Recording`;`replay(recording, handler)` 在冻结的不确定性下
  重跑它(纯的 —— 不触碰真实时钟、RNG 或网络)并返回一份 `Transcript`;
  `verifyDeterminism(recording, handler)` 回放一个(可能已变更的)处理器并返回
  `{ ok, expectedHash, actualHash, divergence? }`,指向第一处不同的输出。`toScenario`、
  `diffTranscripts`、`diffRecordings` 与 `formatDivergence` 补全整个界面。
- **规范哈希 (Canonical hashing)** —— `stableStringify`(每一层键都排序)、
  `canonicalHash`(SHA-256)、`canonicalEqual` 与 `cloneJson`。非有限数值、
  `undefined`、函数与环均被拒绝,因此一次"成功"的哈希绝不掩盖静默的数据丢失。这是
  逐字节相等的基石。
- **确定性来源 (Deterministic sources)** —— 用于 `ctx.now()` 的 `steppingClock` 与
  `sequenceClock`,以及用于 `ctx.random()` 的带种子 mulberry32 PRNG `seededRandom`,
  使一份录制的捕获可以完全不触碰真实时钟或平台 RNG。
- **带录制 IO 带子的 `ReplayContext`** —— 处理器经由 `ctx.now()`、`ctx.random()` 与
  `ctx.respond(key, produce)` 读取一切不确定性。record 时 `produce` 运行且其结果被
  录带;replay 时返回带子且 `produce` 永不被调用。过度读取带子会抛出
  `DeterminismError`,由 verify 呈现为一处分歧。
- **录制格式 v1**(`RECORDING_VERSION = "1"`)—— `serializeRecording`、
  `parseRecording` 与 `assertRecording` 写入、读取并校验落盘形态(`meta`、`events`、
  `clock`、`random`、`responses`,以及带 `entries` + `hash` 的 `transcript`)。畸形
  文件会抛出 `RecordingFormatError`。
- **源适配器 (Source adapters)** —— `fromJsonl`(NDJSON/JSONL 日志,含可选 `select`)、
  `fromEvents`(普通事件数组)与 `fromWebhookFixtures`(捕获的 webhook 投递,按
  `receivedAt` 确定性排序)。
- **CLI**(`octopus-replay`)—— `record`、`verify`、`run` 与 `diff` 命令;
  `--handler`(默认导出的处理器模块)、`-o/--out`、`--seed`、`--clock-start`、
  `--clock-step`。退出码:`0` 正常,`1` 分歧 / 校验失败,`2` 用法或 IO 错误。
- **零运行时依赖**,Node ≥ 22,Apache-2.0。附带双语文档(英文为准 + `*.zh-CN.md`
  副本)、README 徽章、设计文档,以及 `SECURITY.md` / `CONTRIBUTING.md` /
  `CODE_OF_CONDUCT.md`。
