[English](CONTRIBUTING.md) | **简体中文**

# 为 Replay 贡献

感谢你有兴趣参与贡献。本指南覆盖基础事项。

## 开发环境

```bash
npm install
npm test        # node --test
npm run example # 捕获一份录制并校验它
```

需要 Node ≥ 22。

## 提 PR 之前

跑一遍完整的本地门禁 —— CI 会执行相同的检查:

```bash
npm run typecheck      # 完整 strict 下的 tsc --noEmit,必须干净
npm run format:check   # prettier
npm run lint           # eslint
npm test               # node --test
npm run build          # 产出 dist/
```

- **类型安全:** 项目开启 `strict`(含 `exactOptionalPropertyTypes`、
  `verbatimModuleSyntax`、`noUncheckedIndexedAccess`)。除非不可避免并加注释,
  不允许 `any` 逃逸。
- **零第三方依赖:** 唯一的运行时依赖是一方的 `octopus-evidence` 原语(规范化哈希),
  其余只用 Node 内置能力。没有非常充分的理由,不要新增第三方依赖。
- **边界就是重点。** Replay 是确定性测试台,而非日志读取器,也不是处理器的依赖。
  它绝不替换全局对象、拦截网络、为用户代码提供沙箱,也绝不依赖 Observe / Runtime /
  Blackboard —— 边界是 `Handler` 签名与 JSON 事件形态。跨越这些边界的 PR,无论质量
  如何都会被拒绝。
- **确定性。** `replay` 必须保持纯:一份转录仅是录制与处理器的函数 —— 无真实时钟、
  无随机性、无真实 IO。每一个不确定性输入都流经 `ReplayContext`;相等性由规范哈希
  (而非 `JSON.stringify` 的键序)定义。
- **测试:** 新行为需要测试,且必须自洽(无网络、独立临时目录、用后清理)。用
  `steppingClock` / `sequenceClock` / `seededRandom` 驱动录制 —— 断言中绝不使用
  真实时钟时间或 `Math.random`。

## 与测试台协作

- 处理器是 `(event, ctx) => output`,必须经由 `ctx.now()`、`ctx.random()` 与
  `ctx.respond(key, produce)` 读取一切不确定性。一个去调用 `Date.now()` 或
  `Math.random()` 的测试处理器,是测试的 bug,而非测试台的问题。
- 输出必须是可规范化的 JSON —— `record`/`replay` 会经由 `stableStringify` 克隆,
  因此非有限数值、`undefined` 或环会抛错。
- 录制格式带版本(`RECORDING_VERSION`)。任何对落盘形态的更改都要提升版本,并同步
  更新 `assertRecording` 与 [`docs/DESIGN.zh-CN.md`](docs/DESIGN.zh-CN.md)。

## 项目结构

权威的架构、流水线与边界见 [docs/DESIGN.zh-CN.md](docs/DESIGN.zh-CN.md)。代码依据
该规范编写;契约变化时先更新它。

## 提交 / PR

- PR 保持聚焦。说明改了什么、为什么。
- 面向用户的变更请更新 `CHANGELOG.md`。
- 改动公开 API 或 CLI 界面时,更新相关文档(`README.md`、`docs/`)。文档为双语
  (英文为准 + `*.zh-CN.md` 副本);可行时两者一并更新。

## 报告 Bug / 安全问题

普通 bug 请正常提 issue。安全漏洞请遵循 [SECURITY.md](SECURITY.md),不要提交公开
issue。
